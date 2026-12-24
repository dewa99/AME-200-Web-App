/**
 * AME-200 Studio Web — Classic UI Icon Modernizer & UI Switcher Pill
 * Replaces old raster PNG / base64 icons in Classic Vue UI with crisp vector SVGs
 * and adds a top-bar button to switch back to Modern Studio or Stage Live UI anytime.
 */
(function () {
  "use strict";

  const ICONS = window.AME200_ICONS;
  if (!ICONS) return;

  const LABEL_TO_GROUP = {
    OD: "G_OD",
    "过载": "G_OD",
    Comp: "G_COMP",
    "压缩": "G_COMP",
    Filter: "G_FILTER",
    "哇音": "G_FILTER",
    NS: "G_NOISE_GATE",
    "降噪": "G_NOISE_GATE",
    "A+C": "G_AMP_CAB",
    "音箱": "G_AMP_CAB",
    Amp: "G_AMP",
    "箱头": "G_AMP",
    Cab: "G_CAB",
    "箱体": "G_CAB",
    EQ: "G_EQ",
    FX: "G_FX",
    "周边": "G_FX",
    Delay: "G_DELAY",
    "延迟": "G_DELAY",
    Reverb: "G_REVERB",
    "混响": "G_REVERB",
    Level: "G_LEVEL",
    "音量": "G_LEVEL"
  };

  function injectModernVectorCss() {
    const style = document.createElement("style");
    const u = (name, col) => `url("${ICONS.simpleIconDataUri(name, col)}")`;
    style.textContent = `
      /* Replace Classic UI raster background-image icons with crisp vector SVGs */
      .bar .logo {
        background-image: ${u("logo", "#00ffb8")} !important;
        background-size: 28px 28px !important;
        background-repeat: no-repeat !important;
        background-position: center !important;
      }
      .save[data-v-6751d0f9] {
        background-image: ${u("save", "#00ffb8")} !important;
        background-size: 22px 22px !important;
        background-repeat: no-repeat !important;
        background-position: center !important;
      }
      .menu-bar .system[data-v-4f5e74e4] {
        background-image: ${u("settings", "#e2e8f0")} !important;
        background-size: 22px 22px !important;
      }
      .local_preset-list .open {
        background-image: ${u("folder", "#cbd5e1")} !important;
        background-size: 17px 17px !important;
      }
      .local_preset-list .ref {
        background-image: ${u("refresh", "#cbd5e1")} !important;
        background-size: 17px 17px !important;
      }
      .local_preset-list .delete {
        background-image: ${u("trash", "#94a3b8")} !important;
        background-size: 15px 15px !important;
      }
      .bpm-btns .add {
        background-image: ${u("chevronUp", "#e2e8f0")} !important;
        background-size: 14px 14px !important;
      }
      .bpm-btns .sub {
        background-image: ${u("chevronDown", "#e2e8f0")} !important;
        background-size: 14px 14px !important;
      }
      #ame-classic-ui-btn {
        position: fixed;
        top: 5px;
        right: 306px;
        height: 30px;
        z-index: 125;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 0 11px;
        border-radius: 4px;
        border: 1px solid rgba(0, 255, 184, 0.45);
        background: #16191c;
        color: #00ffb8;
        font-family: Inter, -apple-system, sans-serif;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      #ame-classic-ui-btn:hover {
        background: #222930;
      }
      #ame-classic-ui-btn svg {
        width: 14px;
        height: 14px;
      }
    `;
    document.head.appendChild(style);
  }

  const addCardSvgUri = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="84" height="84" viewBox="0 0 84 84">
    <rect x="6" y="6" width="72" height="72" rx="16" fill="#182026" stroke="#00ffb8" stroke-opacity="0.55" stroke-width="2" stroke-dasharray="5 4"/>
    <line x1="42" y1="28" x2="42" y2="56" stroke="#00ffb8" stroke-width="3.2" stroke-linecap="round"/>
    <line x1="28" y1="42" x2="56" y2="42" stroke="#00ffb8" stroke-width="3.2" stroke-linecap="round"/>
  </svg>`)}`;

  function upgradeChainImages() {
    // Upgrade "+" add block button
    document.querySelectorAll(".add-btn img").forEach((img) => {
      if (img.dataset.modernized !== "add") {
        img.src = addCardSvgUri;
        img.dataset.modernized = "add";
      }
    });

    // Upgrade each effect module card icon in EffectChain
    document.querySelectorAll(".drag-list .item").forEach((item) => {
      const img = item.querySelector("img");
      const nameEl = item.querySelector(".fx-name");
      if (!img || !nameEl) return;
      const lbl = nameEl.textContent.trim();
      const grpKey = LABEL_TO_GROUP[lbl];
      if (!grpKey) return;
      const isActive = !nameEl.classList.contains("bypass");
      const stamp = `${grpKey}_${isActive ? "1" : "0"}`;
      if (img.dataset.modernized !== stamp) {
        img.src = ICONS.moduleBadgeDataUri(grpKey, isActive);
        img.dataset.modernized = stamp;
      }
    });
  }

  function openClassicUiChooser() {
    const existing = document.getElementById("ame-classic-chooser");
    if (existing) {
      existing.remove();
      return;
    }
    const overlay = document.createElement("div");
    overlay.id = "ame-classic-chooser";
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:99999;background:rgba(10,13,17,0.82);display:flex;align-items:center;justify-content:center;padding:16px;";
    overlay.innerHTML = `
      <div style="background:#1d2329;border:1px solid #00ffb8;border-radius:12px;width:440px;max-width:95vw;padding:20px;color:#fff;font-family:Inter,sans-serif;box-shadow:0 20px 50px rgba(0,0,0,0.7);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <strong style="color:#00ffb8;font-size:15px;">Select UI Layout</strong>
          <button id="ame-cc-close" style="background:none;border:none;color:#94a3b8;font-size:20px;cursor:pointer;">&times;</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <button data-go-ui="modern" style="padding:12px 14px;border-radius:8px;border:1px solid #38424b;background:#16191c;color:#fff;text-align:left;cursor:pointer;">
            <div style="font-weight:700;color:#00ffb8;margin-bottom:3px;">Modern Studio UI (Mobile &amp; Desktop Responsive)</div>
            <div style="font-size:12px;color:#94a3b8;">Touch-first responsive design, 5 color themes, modern vector icons.</div>
          </button>
          <button data-go-ui="stage" style="padding:12px 14px;border-radius:8px;border:1px solid #38424b;background:#16191c;color:#fff;text-align:left;cursor:pointer;">
            <div style="font-weight:700;color:#38bdf8;margin-bottom:3px;">Stage Live Footswitch UI</div>
            <div style="font-size:12px;color:#94a3b8;">Giant A/B/C/D footswitch pads &amp; stompboxes for iPad/phone live play.</div>
          </button>
          <button data-go-ui="classic" style="padding:12px 14px;border-radius:8px;border:1.5px solid #00ffb8;background:rgba(0,255,184,0.12);color:#fff;text-align:left;cursor:pointer;">
            <div style="font-weight:700;margin-bottom:3px;">Classic Desktop UI (Current &bull; Modern SVG Icons)</div>
            <div style="font-size:12px;color:#cbd5e1;">Original 1280&times;720 desktop AME-200 layout with upgraded vector icons.</div>
          </button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.remove();
    });
    overlay.querySelector("#ame-cc-close").addEventListener("click", () => overlay.remove());
    overlay.querySelectorAll("[data-go-ui]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.goUi;
        localStorage.setItem("ame200_ui_mode", target);
        if (target === "classic") {
          overlay.remove();
        } else {
          location.href = `${location.pathname}?ui=${target}`;
        }
      });
    });
  }

  function initClassicModernizer() {
    injectModernVectorCss();

    const btn = document.createElement("button");
    btn.id = "ame-classic-ui-btn";
    btn.type = "button";
    btn.innerHTML = `${ICONS.UI.palette}<span>Switch UI</span>`;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openClassicUiChooser();
    });
    document.body.appendChild(btn);

    upgradeChainImages();
    const obs = new MutationObserver(() => upgradeChainImages());
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "src"] });
  }

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", initClassicModernizer);
  } else {
    initClassicModernizer();
  }
})();
