/**
 * Call Helper UI — Plugin d'interface pour Unbound (Discord Mobile)
 * Ajoute un indicateur d'état / minuteur visuel et un panneau de contrôle léger
 * pour accompagner l'enregistrement d'appel (ne capture pas l'audio/vidéo système).
 */

const PLUGIN_META = {
  name: "Call Helper UI",
  version: "1.0.0",
  description:
    "Affiche un badge/minuteur d'état discret pendant un appel pour aider à suivre l'enregistrement externe.",
  author: "Custom Unbound Plugin"
};

class CallHelperController {
  constructor() {
    this.isActive = false;
    this.startedAt = null;
    this.elapsedSeconds = 0;
    this.timerId = null;
    this.container = null;
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    const snapshot = this.getState();
    for (const fn of this.listeners) {
      try {
        fn(snapshot);
      } catch (err) {
        console.error("[CallHelperUI] Listener error:", err);
      }
    }
  }

  getState() {
    return {
      isActive: this.isActive,
      elapsedSeconds: this.elapsedSeconds,
      formattedTime: formatDuration(this.elapsedSeconds)
    };
  }

  toggle() {
    if (this.isActive) {
      this.stop();
    } else {
      this.start();
    }
  }

  start() {
    if (this.isActive) return;
    this.isActive = true;
    this.startedAt = Date.now() - this.elapsedSeconds * 1000;
    this.timerId = setInterval(() => {
      this.elapsedSeconds = Math.floor((Date.now() - this.startedAt) / 1000);
      this.notify();
    }, 1000);
    this.notify();
  }

  stop() {
    this.isActive = false;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    this.notify();
  }

  reset() {
    this.stop();
    this.elapsedSeconds = 0;
    this.startedAt = null;
    this.notify();
  }

  destroy() {
    this.stop();
    this.listeners.clear();
    if (this.container && this.container.parentNode) {
      this.container.parentNode.removeChild(this.container);
    }
    this.container = null;
  }
}

function formatDuration(totalSeconds) {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function createOverlayBadge(controller) {
  if (typeof document === "undefined" || !document.body) {
    return null;
  }

  const existing = document.getElementById("call-helper-ui-badge");
  if (existing) {
    existing.remove();
  }

  const host = document.createElement("div");
  host.id = "call-helper-ui-badge";
  host.setAttribute("role", "region");
  host.setAttribute("aria-label", "Call Helper UI");

  Object.assign(host.style, {
    position: "fixed",
    top: "56px",
    right: "12px",
    zIndex: "9999",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "6px 10px",
    borderRadius: "999px",
    backgroundColor: "rgba(24, 25, 28, 0.92)",
    color: "#ffffff",
    fontFamily: "system-ui, -apple-system, sans-serif",
    fontSize: "12px",
    fontWeight: "600",
    boxShadow: "0 4px 14px rgba(0, 0, 0, 0.35)",
    border: "1px solid rgba(255, 255, 255, 0.14)",
    backdropFilter: "blur(8px)",
    userSelect: "none"
  });

  const dot = document.createElement("span");
  Object.assign(dot.style, {
    width: "8px",
    height: "8px",
    borderRadius: "50%",
    backgroundColor: "#72767d",
    display: "inline-block",
    flexShrink: "0"
  });

  const label = document.createElement("span");
  label.textContent = "Repère 00:00";

  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.textContent = "Démarrer";
  Object.assign(toggleBtn.style, {
    border: "none",
    borderRadius: "999px",
    padding: "3px 8px",
    fontSize: "11px",
    fontWeight: "600",
    cursor: "pointer",
    backgroundColor: "#5865f2",
    color: "#ffffff"
  });

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.textContent = "↺";
  resetBtn.title = "Réinitialiser";
  Object.assign(resetBtn.style, {
    border: "none",
    borderRadius: "999px",
    padding: "2px 6px",
    fontSize: "11px",
    cursor: "pointer",
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    color: "#dcddde"
  });

  toggleBtn.addEventListener("click", () => controller.toggle());
  resetBtn.addEventListener("click", () => controller.reset());

  host.append(dot, label, toggleBtn, resetBtn);
  document.body.appendChild(host);
  controller.container = host;

  controller.subscribe((state) => {
    label.textContent = `${state.isActive ? "Actif" : "Repère"} ${state.formattedTime}`;
    dot.style.backgroundColor = state.isActive ? "#ed4245" : "#72767d";
    toggleBtn.textContent = state.isActive ? "Pause" : "Démarrer";
    toggleBtn.style.backgroundColor = state.isActive ? "#faa61a" : "#5865f2";
  });

  return host;
}

let activeController = null;
let unsubscribeBadge = null;

export default {
  meta: PLUGIN_META,

  onLoad() {
    activeController = new CallHelperController();
    createOverlayBadge(activeController);
    console.log(`[${PLUGIN_META.name} v${PLUGIN_META.version}] Chargé.`);
  },

  onUnload() {
    if (typeof unsubscribeBadge === "function") {
      unsubscribeBadge();
      unsubscribeBadge = null;
    }
    if (activeController) {
      activeController.destroy();
      activeController = null;
    }
    console.log(`[${PLUGIN_META.name}] Déchargé.`);
  }
};
