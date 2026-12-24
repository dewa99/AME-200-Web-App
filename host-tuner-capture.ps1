param(
  [ValidateSet("list", "capture")]
  [string]$Mode = "list",
  [int]$DeviceIndex = -1
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$csharpSource = @"
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class Ame200HostPitch
{
    private const int MMSYSERR_NOERROR = 0;
    private const ushort WAVE_FORMAT_PCM = 1;
    private const uint WHDR_DONE = 0x00000001;
    private const uint WHDR_PREPARED = 0x00000002;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WAVEINCAPSW
    {
        public ushort wMid;
        public ushort wPid;
        public uint vDriverVersion;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string szPname;
        public uint dwFormats;
        public ushort wChannels;
        public ushort wReserved1;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WAVEFORMATEX
    {
        public ushort wFormatTag;
        public ushort nChannels;
        public uint nSamplesPerSec;
        public uint nAvgBytesPerSec;
        public ushort nBlockAlign;
        public ushort wBitsPerSample;
        public ushort cbSize;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WAVEHDR
    {
        public IntPtr lpData;
        public uint dwBufferLength;
        public uint dwBytesRecorded;
        public IntPtr dwUser;
        public uint dwFlags;
        public uint dwLoops;
        public IntPtr lpNext;
        public IntPtr reserved;
    }

    [DllImport("winmm.dll")]
    private static extern uint waveInGetNumDevs();

    [DllImport("winmm.dll", CharSet = CharSet.Unicode)]
    private static extern int waveInGetDevCapsW(UIntPtr uDeviceID, out WAVEINCAPSW pwoc, uint cbwoc);

    [DllImport("winmm.dll")]
    private static extern int waveInOpen(out IntPtr phwi, uint uDeviceID, ref WAVEFORMATEX pwfx, IntPtr dwCallback, IntPtr dwInstance, uint fdwOpen);

    [DllImport("winmm.dll")]
    private static extern int waveInPrepareHeader(IntPtr hwi, IntPtr pwh, uint cbwh);

    [DllImport("winmm.dll")]
    private static extern int waveInUnprepareHeader(IntPtr hwi, IntPtr pwh, uint cbwh);

    [DllImport("winmm.dll")]
    private static extern int waveInAddBuffer(IntPtr hwi, IntPtr pwh, uint cbwh);

    [DllImport("winmm.dll")]
    private static extern int waveInStart(IntPtr hwi);

    [DllImport("winmm.dll")]
    private static extern int waveInReset(IntPtr hwi);

    [DllImport("winmm.dll")]
    private static extern int waveInClose(IntPtr hwi);

    private static string EscapeJson(string s)
    {
        if (string.IsNullOrEmpty(s)) return "";
        StringBuilder sb = new StringBuilder(s.Length + 4);
        foreach (char c in s)
        {
            if (c == '\\') sb.Append("\\\\");
            else if (c == '"') sb.Append("\\\"");
            else if (c < 0x20) sb.Append(' ');
            else sb.Append(c);
        }
        return sb.ToString().Trim();
    }

    public static string GetDevicesJson()
    {
        uint count = waveInGetNumDevs();
        StringBuilder sb = new StringBuilder();
        sb.Append("[");
        bool first = true;
        uint structSize = (uint)Marshal.SizeOf(typeof(WAVEINCAPSW));
        for (uint i = 0; i < count; i++)
        {
            WAVEINCAPSW caps;
            if (waveInGetDevCapsW((UIntPtr)i, out caps, structSize) == MMSYSERR_NOERROR)
            {
                string name = EscapeJson(caps.szPname);
                bool isAme = name.IndexOf("AME-200", StringComparison.OrdinalIgnoreCase) >= 0 ||
                             name.IndexOf("AME200", StringComparison.OrdinalIgnoreCase) >= 0;
                if (!first) sb.Append(",");
                first = false;
                sb.AppendFormat(
                    CultureInfo.InvariantCulture,
                    "{{\"index\":{0},\"name\":\"{1}\",\"isAme200\":{2}}}",
                    i,
                    name,
                    isAme ? "true" : "false"
                );
            }
        }
        sb.Append("]");
        return sb.ToString();
    }

    private static double ComputeExactNsdf(float[] x, int n, int tau)
    {
        int limit = n - tau;
        if (limit <= 0) return -1.0;
        double acf = 0.0;
        double div = 0.0;
        for (int i = 0; i < limit; i++)
        {
            float a = x[i];
            float b = x[i + tau];
            acf += a * b;
            div += a * a + b * b;
        }
        if (div <= 1e-12) return 0.0;
        return (2.0 * acf) / div;
    }

    private static void DetectPitchMcLeod(float[] buf, int sampleRate, out double outFreq, out double outRms, out double outConf)
    {
        int n = buf.Length;
        double mean = 0.0;
        for (int i = 0; i < n; i++) mean += buf[i];
        mean /= n;

        double sqSum = 0.0;
        float[] x = new float[n];
        for (int i = 0; i < n; i++)
        {
            float v = (float)(buf[i] - mean);
            x[i] = v;
            sqSum += v * v;
        }

        outRms = Math.Sqrt(sqSum / n);
        outFreq = 0.0;
        outConf = 0.0;

        if (outRms < 0.0012) return;

        // 29.4 Hz (5-string bass B0) .. ~1297 Hz (24th fret high E)
        const int minTau = 34;
        const int maxTau = 1500;
        int analysisLen = Math.Min(n, 3200);

        // Fast stride-2 coarse NSDF pass
        int coarseCount = (maxTau - minTau) / 2 + 1;
        double[] coarse = new double[coarseCount];
        for (int idx = 0; idx < coarseCount; idx++)
        {
            int tau = minTau + idx * 2;
            int limit = analysisLen - tau;
            double acf = 0.0;
            double div = 0.0;
            for (int i = 0; i < limit; i += 2)
            {
                float a = x[i];
                float b = x[i + tau];
                acf += a * b;
                div += a * a + b * b;
            }
            coarse[idx] = div > 1e-12 ? (2.0 * acf) / div : 0.0;
        }

        // Collect positive coarse lobes after first zero-crossing below 0
        List<int> peakTaus = new List<int>();
        List<double> peakVals = new List<double>();

        int startIdx = 0;
        while (startIdx < coarseCount && coarse[startIdx] > 0.0) startIdx++;

        bool inPositiveLobe = false;
        int lobeBestIdx = -1;
        double lobeBestVal = -1.0;

        for (int idx = startIdx; idx < coarseCount; idx++)
        {
            double val = coarse[idx];
            if (val > 0.0)
            {
                if (!inPositiveLobe)
                {
                    inPositiveLobe = true;
                    lobeBestIdx = idx;
                    lobeBestVal = val;
                }
                else if (val > lobeBestVal)
                {
                    lobeBestIdx = idx;
                    lobeBestVal = val;
                }
            }
            else if (inPositiveLobe)
            {
                if (lobeBestVal > 0.42)
                {
                    peakTaus.Add(minTau + lobeBestIdx * 2);
                    peakVals.Add(lobeBestVal);
                }
                inPositiveLobe = false;
            }
        }
        if (inPositiveLobe && lobeBestVal > 0.42)
        {
            peakTaus.Add(minTau + lobeBestIdx * 2);
            peakVals.Add(lobeBestVal);
        }

        if (peakTaus.Count == 0) return;

        // Refine each candidate peak at full 1-sample resolution
        double globalBestVal = -1.0;
        int[] refinedTau = new int[peakTaus.Count];
        double[] refinedVal = new double[peakTaus.Count];

        for (int p = 0; p < peakTaus.Count; p++)
        {
            int center = peakTaus[p];
            int rStart = Math.Max(minTau, center - 3);
            int rEnd = Math.Min(maxTau, center + 3);
            int bestT = center;
            double bestV = -1.0;
            for (int t = rStart; t <= rEnd; t++)
            {
                double v = ComputeExactNsdf(x, analysisLen, t);
                if (v > bestV)
                {
                    bestV = v;
                    bestT = t;
                }
            }
            refinedTau[p] = bestT;
            refinedVal[p] = bestV;
            if (bestV > globalBestVal) globalBestVal = bestV;
        }

        if (globalBestVal < 0.55) return;

        // McLeod threshold (first key maximum >= 0.85 * globalMax avoids harmonic octave jump)
        double threshold = globalBestVal * 0.85;
        int chosenTau = refinedTau[0];
        double chosenVal = refinedVal[0];
        for (int p = 0; p < refinedTau.Length; p++)
        {
            if (refinedVal[p] >= threshold)
            {
                chosenTau = refinedTau[p];
                chosenVal = refinedVal[p];
                break;
            }
        }

        // 3-point parabolic interpolation for sub-0.2 cent accuracy
        double y1 = ComputeExactNsdf(x, analysisLen, Math.Max(1, chosenTau - 1));
        double y2 = chosenVal;
        double y3 = ComputeExactNsdf(x, analysisLen, chosenTau + 1);
        double denom = y1 - 2.0 * y2 + y3;
        double delta = 0.0;
        if (Math.Abs(denom) > 1e-9)
        {
            delta = 0.5 * (y1 - y3) / denom;
            if (delta < -1.0 || delta > 1.0) delta = 0.0;
        }

        double trueTau = chosenTau + delta;
        if (trueTau <= 0.0) return;

        outFreq = sampleRate / trueTau;
        outConf = Math.Min(1.0, Math.Max(0.0, y2));
    }

    public static void CaptureLoop(int requestedDeviceIndex)
    {
        uint count = waveInGetNumDevs();
        if (count == 0)
        {
            Console.WriteLine("{\"type\":\"error\",\"message\":\"No Windows audio recording inputs detected.\"}");
            return;
        }

        int targetIdx = requestedDeviceIndex;
        string targetName = "Default Input";
        uint capsSize = (uint)Marshal.SizeOf(typeof(WAVEINCAPSW));

        if (targetIdx < 0 || targetIdx >= (int)count)
        {
            targetIdx = 0;
            for (uint i = 0; i < count; i++)
            {
                WAVEINCAPSW c;
                if (waveInGetDevCapsW((UIntPtr)i, out c, capsSize) == MMSYSERR_NOERROR)
                {
                    string nm = c.szPname ?? "";
                    if (nm.IndexOf("AME-200", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        nm.IndexOf("AME200", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        targetIdx = (int)i;
                        break;
                    }
                }
            }
        }

        WAVEINCAPSW chosenCaps;
        if (waveInGetDevCapsW((UIntPtr)(uint)targetIdx, out chosenCaps, capsSize) == MMSYSERR_NOERROR)
        {
            targetName = EscapeJson(chosenCaps.szPname);
        }

        const int sampleRate = 44100;
        const int hopSamples = 2048;
        const int windowSamples = 4096;
        const int numBuffers = 4;

        WAVEFORMATEX fmt = new WAVEFORMATEX();
        fmt.wFormatTag = WAVE_FORMAT_PCM;
        fmt.nChannels = 1;
        fmt.nSamplesPerSec = sampleRate;
        fmt.wBitsPerSample = 16;
        fmt.nBlockAlign = 2;
        fmt.nAvgBytesPerSec = sampleRate * 2;
        fmt.cbSize = 0;

        IntPtr hWaveIn = IntPtr.Zero;
        int rc = waveInOpen(out hWaveIn, (uint)targetIdx, ref fmt, IntPtr.Zero, IntPtr.Zero, 0);
        if (rc != MMSYSERR_NOERROR || hWaveIn == IntPtr.Zero)
        {
            Console.WriteLine(string.Format(CultureInfo.InvariantCulture, "{{\"type\":\"error\",\"message\":\"waveInOpen failed (code {0})\"}}", rc));
            return;
        }

        short[][] pcmBuffers = new short[numBuffers][];
        GCHandle[] pcmPins = new GCHandle[numBuffers];
        IntPtr[] hdrPtrs = new IntPtr[numBuffers];
        uint hdrSize = (uint)Marshal.SizeOf(typeof(WAVEHDR));
        float[] rollingWindow = new float[windowSamples];

        try
        {
            for (int b = 0; b < numBuffers; b++)
            {
                pcmBuffers[b] = new short[hopSamples];
                pcmPins[b] = GCHandle.Alloc(pcmBuffers[b], GCHandleType.Pinned);
                WAVEHDR hdr = new WAVEHDR();
                hdr.lpData = pcmPins[b].AddrOfPinnedObject();
                hdr.dwBufferLength = (uint)(hopSamples * 2);
                hdr.dwFlags = 0;
                hdrPtrs[b] = Marshal.AllocHGlobal((int)hdrSize);
                Marshal.StructureToPtr(hdr, hdrPtrs[b], false);
                waveInPrepareHeader(hWaveIn, hdrPtrs[b], hdrSize);
                waveInAddBuffer(hWaveIn, hdrPtrs[b], hdrSize);
            }

            waveInStart(hWaveIn);
            Console.WriteLine(string.Format(
                CultureInfo.InvariantCulture,
                "{{\"type\":\"started\",\"deviceIndex\":{0},\"deviceName\":\"{1}\"}}",
                targetIdx,
                targetName
            ));
            Console.Out.Flush();

            int nextBuf = 0;
            bool windowPrimed = false;

            while (true)
            {
                WAVEHDR curHdr = (WAVEHDR)Marshal.PtrToStructure(hdrPtrs[nextBuf], typeof(WAVEHDR));
                if ((curHdr.dwFlags & WHDR_DONE) == 0)
                {
                    Thread.Sleep(8);
                    continue;
                }

                int recordedSamples = (int)(curHdr.dwBytesRecorded / 2);
                if (recordedSamples > 0)
                {
                    if (recordedSamples >= windowSamples)
                    {
                        for (int i = 0; i < windowSamples; i++)
                        {
                            rollingWindow[i] = pcmBuffers[nextBuf][i] / 32768.0f;
                        }
                        windowPrimed = true;
                    }
                    else
                    {
                        int keep = windowSamples - recordedSamples;
                        Array.Copy(rollingWindow, recordedSamples, rollingWindow, 0, keep);
                        for (int i = 0; i < recordedSamples; i++)
                        {
                            rollingWindow[keep + i] = pcmBuffers[nextBuf][i] / 32768.0f;
                        }
                        if (recordedSamples >= hopSamples) windowPrimed = true;
                    }

                    if (windowPrimed)
                    {
                        double freq, rms, conf;
                        DetectPitchMcLeod(rollingWindow, sampleRate, out freq, out rms, out conf);
                        Console.WriteLine(string.Format(
                            CultureInfo.InvariantCulture,
                            "{{\"type\":\"pitch\",\"freq\":{0:F3},\"rms\":{1:F5},\"confidence\":{2:F3},\"deviceIndex\":{3},\"deviceName\":\"{4}\"}}",
                            freq,
                            rms,
                            conf,
                            targetIdx,
                            targetName
                        ));
                        Console.Out.Flush();
                    }
                }

                // Re-queue buffer
                curHdr.dwBytesRecorded = 0;
                curHdr.dwFlags &= ~WHDR_DONE;
                Marshal.StructureToPtr(curHdr, hdrPtrs[nextBuf], false);
                waveInAddBuffer(hWaveIn, hdrPtrs[nextBuf], hdrSize);
                nextBuf = (nextBuf + 1) % numBuffers;
            }
        }
        finally
        {
            try { waveInReset(hWaveIn); } catch {}
            for (int b = 0; b < numBuffers; b++)
            {
                if (hdrPtrs[b] != IntPtr.Zero)
                {
                    try { waveInUnprepareHeader(hWaveIn, hdrPtrs[b], hdrSize); } catch {}
                    Marshal.FreeHGlobal(hdrPtrs[b]);
                }
                if (pcmPins[b].IsAllocated) pcmPins[b].Free();
            }
            try { waveInClose(hWaveIn); } catch {}
        }
    }
}
"@

Add-Type -TypeDefinition $csharpSource -Language CSharp

if ($Mode -eq "list") {
  Write-Output ([Ame200HostPitch]::GetDevicesJson())
} else {
  [Ame200HostPitch]::CaptureLoop($DeviceIndex)
}
