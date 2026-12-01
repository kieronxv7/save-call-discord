/**
 * Call Helper UI v3 — Plugin d'interface pour Unbound (Discord Mobile)
 *
 * Fonctionnalités :
 * - Détection automatique de l'entrée/sortie d'un appel privé ou d'un salon vocal de serveur
 * - Chronomètre automatique avec indicateur visuel discret + marqueurs horodatés ("+ Repère")
 * - Export direct du journal d'appel en fichier (.txt / .json) via téléchargement ou menu de partage
 * - Import d'une vidéo enregistrée avec l'enregistreur natif du téléphone pour la lier au journal
 *   et exporter / partager l'ensemble proprement
 *
 * Note technique : Un plugin JS dans Discord mobile ne peut pas enregistrer lui-même la vidéo
 * de l'écran ni écrire directement dans la photothèque système sans passer par le sélecteur
 * ou la feuille de partage de l'OS.
 */

const PLUGIN_META = {
  name: "Call Helper UI",
  version: "3.0.0",
  description:
    "Chronomètre auto en appel privé/serveur, repères horodatés, liaison vidéo et export/partage du rendu.",
  author: "Custom Unbound Plugin"
};

function formatDuration(totalSeconds) {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

class CallSessionController {
  constructor() {
    this.isActive = false;
    this.autoMode = true;
    this.callContext = "Aucun appel détecté";
    this.startedAt = null;
    this.elapsedSeconds = 0;
    this.timerId = null;
    this.markers = [];
    this.attachedVideo = null;
    this.listeners = new Set();
    this.container = null;
    this.observer = null;
    this.scanInterval = null;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    const state = this.getState();
    for (const fn of this.listeners) {
      try {
        fn(state);
      } catch (err) {
        console.error("[CallHelperUI] Erreur listener:", err);
      }
    }
  }

  getState() {
    return {
      isActive: this.isActive,
      autoMode: this.autoMode,
      callContext: this.callContext,
      elapsedSeconds: this.elapsedSeconds,
      formattedTime: formatDuration(this.elapsedSeconds),
      markers: [...this.markers],
      attachedVideo: this.attachedVideo
    };
  }

  start(contextLabel) {
    if (contextLabel) {
      this.callContext = contextLabel;
    }
    if (this.isActive) {
      this.notify();
      return;
    }
    this.isActive = true;
    this.startedAt = Date.now() - this.elapsedSeconds * 1000;
    this.timerId = setInterval(() => {
      this.elapsedSeconds = Math.floor((Date.now() - this.startedAt) / 1000);
      this.notify();
    }, 1000);
    this.notify();
  }

  stop() {
    if (!this.isActive) return;
    this.isActive = false;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    this.notify();
  }

  toggle() {
    if (this.isActive) {
      this.stop();
    } else {
      this.start(this.callContext === "Aucun appel détecté" ? "Session manuelle" : this.callContext);
    }
  }

  toggleAutoMode() {
    this.autoMode = !this.autoMode;
    this.notify();
  }

  addMarker(note = "") {
    const timestamp = formatDuration(this.elapsedSeconds);
    const label = note.trim() || `Moment clé #${this.markers.length + 1}`;
    this.markers.push({
      id: Date.now() + Math.random(),
      time: timestamp,
      seconds: this.elapsedSeconds,
      label
    });
    this.notify();
  }

  attachVideoFile(file) {
    if (!file) return;
    if (this.attachedVideo && this.attachedVideo.url) {
      URL.revokeObjectURL(this.attachedVideo.url);
    }
    this.attachedVideo = {
      file,
      name: file.name,
      sizeMB: (file.size / (1024 * 1024)).toFixed(1),
      url: URL.createObjectURL(file)
    };
    this.notify();
  }

  reset() {
    this.stop();
    this.elapsedSeconds = 0;
    this.startedAt = null;
    this.markers = [];
    if (this.attachedVideo && this.attachedVideo.url) {
      URL.revokeObjectURL(this.attachedVideo.url);
    }
    this.attachedVideo = null;
    this.notify();
  }

  buildLogText() {
    const dateStr = new Date().toLocaleString("fr-FR");
    const lines = [
      `=== Journal d'appel Discord (${dateStr}) ===`,
      `Contexte : ${this.callContext}`,
      `Durée totale : ${formatDuration(this.elapsedSeconds)}`,
      `Vidéo associée : ${
        this.attachedVideo
          ? `${this.attachedVideo.name} (${this.attachedVideo.sizeMB} Mo)`
          : "Aucune vidéo importée"
      }`,
      `Marqueurs (${this.markers.length}) :`
    ];
    if (this.markers.length === 0) {
      lines.push("  - Aucun marqueur enregistré");
    } else {
      for (const m of this.markers) {
        lines.push(`  - [${m.time}] ${m.label}`);
      }
    }
    return lines.join("\n");
  }

  buildFilenameBase() {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    return `discord-call-${stamp}`;
  }

  downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  exportLogFile() {
    const blob = new Blob([this.buildLogText()], { type: "text/plain;charset=utf-8" });
    this.downloadBlob(blob, `${this.buildFilenameBase()}-journal.txt`);
  }

  async shareOrSaveBundle() {
    const logText = this.buildLogText();
    const logFile = new File([logText], `${this.buildFilenameBase()}-journal.txt`, {
      type: "text/plain"
    });

    const filesToShare = [logFile];
    if (this.attachedVideo && this.attachedVideo.file) {
      filesToShare.push(this.attachedVideo.file);
    }

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: filesToShare })
    ) {
      await navigator.share({
        title: "Rendu d'appel Discord",
        text: logText,
        files: filesToShare
      });
      return "shared";
    }

    // Repli : téléchargement direct du fichier journal (.txt)
    this.exportLogFile();
    return "downloaded";
  }

  detectCallInDom() {
    if (typeof document === "undefined" || !document.body) return null;

    const selectors = [
      '[aria-label*="Déconnecter"]',
      '[aria-label*="Disconnect"]',
      '[aria-label*="Couper le micro"]',
      '[aria-label*="Mute"]',
      '[aria-label*="Partager votre écran"]',
      '[aria-label*="Share Your Screen"]',
      '[class*="voiceCall"]',
      '[class*="rtcConnectionStatus"]'
    ];

    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        const isServer = Boolean(
          document.querySelector('[aria-label*="Salon vocal"], [aria-label*="Voice Channel"]')
        );
        return isServer ? "Salon vocal serveur" : "Appel Discord actif";
      }
    }
    return null;
  }

  startAutoDetection() {
    const check = () => {
      const detected = this.detectCallInDom();
      if (detected) {
        if (this.callContext !== detected) {
          this.callContext = detected;
        }
        if (this.autoMode && !this.isActive) {
          this.start(detected);
        } else {
          this.notify();
        }
      } else {
        if (this.autoMode && this.isActive && this.callContext !== "Session manuelle") {
          this.stop();
        }
        if (this.callContext !== "Aucun appel détecté" && !this.isActive) {
          this.callContext = "Aucun appel détecté";
          this.notify();
        }
      }
    };

    if (typeof MutationObserver !== "undefined" && document.body) {
      this.observer = new MutationObserver(() => check());
      this.observer.observe(document.body, { childList: true, subtree: true });
    }
    this.scanInterval = setInterval(check, 2000);
    check();
  }

  destroy() {
    this.stop();
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.scanInterval) {
      clearInterval(this.scanInterval);
      this.scanInterval = null;
    }
    this.listeners.clear();
    if (this.container && this.container.parentNode) {
      this.container.parentNode.removeChild(this.container);
    }
    this.container = null;
  }
}

function createOverlayUI(controller) {
  if (typeof document === "undefined" || !document.body) return null;

  const existing = document.getElementById("call-helper-ui-v3");
  if (existing) existing.remove();

  let expanded = false;

  const root = document.createElement("div");
  root.id = "call-helper-ui-v3";
  Object.assign(root.style, {
    position: "fixed",
    top: "54px",
    right: "10px",
    zIndex: "9999",
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    gap: "6px",
    fontFamily: "system-ui, -apple-system, sans-serif",
    userSelect: "none"
  });

  // Pilule compacte
  const pill = document.createElement("div");
  Object.assign(pill.style, {
    display: "flex",
    alignItems: "center",
    gap: "7px",
    padding: "6px 10px",
    borderRadius: "999px",
    backgroundColor: "rgba(24, 25, 28, 0.94)",
    color: "#ffffff",
    fontSize: "12px",
    fontWeight: "600",
    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.4)",
    border: "1px solid rgba(255, 255, 255, 0.14)",
    backdropFilter: "blur(8px)"
  });

  const dot = document.createElement("span");
  Object.assign(dot.style, {
    width: "8px",
    height: "8px",
    borderRadius: "50%",
    backgroundColor: "#72767d",
    flexShrink: "0"
  });

  const timeLabel = document.createElement("span");
  timeLabel.textContent = "00:00";

  const mainBtn = makeBtn("Démarrer", "#5865f2");
  const markBtn = makeBtn("+ Repère", "rgba(255,255,255,0.14)");
  const expandBtn = makeBtn("▾", "rgba(255,255,255,0.1)");

  pill.append(dot, timeLabel, mainBtn, markBtn, expandBtn);

  // Panneau dépliable
  const panel = document.createElement("div");
  Object.assign(panel.style, {
    display: "none",
    width: "265px",
    padding: "10px",
    borderRadius: "12px",
    backgroundColor: "rgba(24, 25, 28, 0.96)",
    color: "#dcddde",
    fontSize: "12px",
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
    border: "1px solid rgba(255, 255, 255, 0.14)",
    backdropFilter: "blur(10px)"
  });

  const statusLine = document.createElement("div");
  Object.assign(statusLine.style, {
    fontSize: "11px",
    color: "#b9bbbe",
    marginBottom: "4px"
  });

  const videoStatus = document.createElement("div");
  Object.assign(videoStatus.style, {
    fontSize: "11px",
    color: "#8e9297",
    marginBottom: "6px"
  });

  const tipLine = document.createElement("div");
  tipLine.textContent =
    "1. Filmez avec l'enregistreur d'écran + micro du téléphone. 2. Liez la vidéo ici pour exporter/partager le rendu complet.";
  Object.assign(tipLine.style, {
    fontSize: "11px",
    color: "#8e9297",
    backgroundColor: "rgba(255,255,255,0.05)",
    padding: "6px 8px",
    borderRadius: "8px",
    marginBottom: "8px",
    lineHeight: "1.35"
  });

  const markerList = document.createElement("div");
  Object.assign(markerList.style, {
    maxHeight: "100px",
    overflowY: "auto",
    marginBottom: "8px",
    fontSize: "11px"
  });

  // Sélecteur de fichier vidéo masqué
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "video/*";
  fileInput.style.display = "none";

  const actionsRow = document.createElement("div");
  Object.assign(actionsRow.style, {
    display: "flex",
    flexWrap: "wrap",
    gap: "6px"
  });

  const autoBtn = makeBtn("Auto : ON", "#3ba55d");
  const pickVideoBtn = makeBtn("Lier vidéo", "#4f545c");
  const saveRenderBtn = makeBtn("Sauvegarder / Partager", "#5865f2");
  const copyBtn = makeBtn("Copier texte", "rgba(255,255,255,0.14)");
  const resetBtn = makeBtn("Réinit.", "#ed4245");

  actionsRow.append(autoBtn, pickVideoBtn, saveRenderBtn, copyBtn, resetBtn);
  panel.append(statusLine, videoStatus, tipLine, markerList, fileInput, actionsRow);
  root.append(pill, panel);
  document.body.appendChild(root);
  controller.container = root;

  mainBtn.addEventListener("click", () => controller.toggle());
  markBtn.addEventListener("click", () => controller.addMarker());
  expandBtn.addEventListener("click", () => {
    expanded = !expanded;
    panel.style.display = expanded ? "block" : "none";
    expandBtn.textContent = expanded ? "▴" : "▾";
  });
  autoBtn.addEventListener("click", () => controller.toggleAutoMode());
  pickVideoBtn.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) controller.attachVideoFile(file);
  });

  saveRenderBtn.addEventListener("click", async () => {
    try {
      const mode = await controller.shareOrSaveBundle();
      saveRenderBtn.textContent = mode === "shared" ? "Partagé !" : "Téléchargé !";
    } catch (err) {
      console.warn("[CallHelperUI] Partage annulé ou indisponible:", err);
      controller.exportLogFile();
      saveRenderBtn.textContent = "Journal sauvé";
    }
    setTimeout(() => {
      saveRenderBtn.textContent = "Sauvegarder / Partager";
    }, 2000);
  });

  copyBtn.addEventListener("click", async () => {
    const text = controller.buildLogText();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        copyBtn.textContent = "Copié !";
      } else {
        console.log(text);
        copyBtn.textContent = "Voir console";
      }
    } catch {
      console.log(text);
      copyBtn.textContent = "Voir console";
    }
    setTimeout(() => {
      copyBtn.textContent = "Copier texte";
    }, 1800);
  });

  resetBtn.addEventListener("click", () => {
    fileInput.value = "";
    controller.reset();
  });

  controller.subscribe((state) => {
    timeLabel.textContent = state.formattedTime;
    dot.style.backgroundColor = state.isActive ? "#ed4245" : "#72767d";
    mainBtn.textContent = state.isActive ? "Pause" : "Démarrer";
    mainBtn.style.backgroundColor = state.isActive ? "#faa61a" : "#5865f2";
    autoBtn.textContent = `Auto : ${state.autoMode ? "ON" : "OFF"}`;
    autoBtn.style.backgroundColor = state.autoMode ? "#3ba55d" : "#4f545c";
    statusLine.textContent = `État : ${state.callContext}`;
    videoStatus.textContent = state.attachedVideo
      ? `Vidéo liée : ${state.attachedVideo.name} (${state.attachedVideo.sizeMB} Mo)`
      : "Vidéo liée : aucune";

    markerList.innerHTML = "";
    if (state.markers.length === 0) {
      const empty = document.createElement("div");
      empty.textContent = "Aucun marqueur pour l'instant.";
      empty.style.color = "#72767d";
      markerList.appendChild(empty);
    } else {
      for (const m of state.markers) {
        const item = document.createElement("div");
        item.textContent = `• [${m.time}] ${m.label}`;
        item.style.padding = "2px 0";
        markerList.appendChild(item);
      }
    }
  });

  return root;
}

function makeBtn(label, bg) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = label;
  Object.assign(btn.style, {
    border: "none",
    borderRadius: "999px",
    padding: "3px 8px",
    fontSize: "11px",
    fontWeight: "600",
    cursor: "pointer",
    backgroundColor: bg,
    color: "#ffffff"
  });
  return btn;
}

let controller = null;

export default {
  meta: PLUGIN_META,

  onLoad() {
    controller = new CallSessionController();
    createOverlayUI(controller);
    controller.startAutoDetection();
    console.log(`[${PLUGIN_META.name} v${PLUGIN_META.version}] Chargé.`);
  },

  onUnload() {
    if (controller) {
      controller.destroy();
      controller = null;
    }
    console.log(`[${PLUGIN_META.name}] Déchargé.`);
  }
};
