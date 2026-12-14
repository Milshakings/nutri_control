import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, setDoc, onSnapshot, collection, getDocs } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const FB_CFG_KEY = "nutricontrol_firebase_cfg_v1";
let auth = null;
let db = null;
let currentUser = null;
let unsubMeta = null;
let unsubActiveDay = null;
let watchedDate = null;

function getConfig() {
  try {
    const raw = localStorage.getItem(FB_CFG_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function parseLooseConfig(rawText) {
  try {
    return JSON.parse(rawText);
  } catch (e) {
    const cleaned = rawText
      .replace(/(const|let|var)\s+\w+\s*=\s*/, "")
      .replace(/;\s*$/, "")
      .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
      .replace(/'/g, '"');
    return JSON.parse(cleaned);
  }
}

function bindMetaListener(uid) {
  if (unsubMeta) unsubMeta();
  const metaRef = doc(db, "users", uid, "meta", "profile");
  unsubMeta = onSnapshot(metaRef, (snap) => {
    if (!snap.exists()) {
      window.syncMetaToCloud({
        theme: window.AppStore.state.theme,
        goals: window.AppStore.state.goals,
        savedFoods: window.AppStore.state.savedFoods,
        updatedAt: window.AppStore.state.metaUpdatedAt || Date.now()
      });
      return;
    }
    const remote = snap.data();
    if ((remote.updatedAt || 0) > (window.AppStore.state.metaUpdatedAt || 0)) {
      window.AppStore.isRemoteUpdate = true;
      window.AppStore.state.theme = remote.theme || window.AppStore.state.theme;
      window.AppStore.state.goals = remote.goals || window.AppStore.state.goals;
      window.AppStore.state.savedFoods = remote.savedFoods || [];
      window.AppStore.state.metaUpdatedAt = remote.updatedAt;
      window.AppStore.saveLocalOnly();
      window.applyTheme?.(window.AppStore.state.theme);
      window.syncManualInputs?.();
      window.renderDailyView?.();
      window.AppStore.isRemoteUpdate = false;
    }
  });
}

window.watchCloudDay = (ds) => {
  watchedDate = ds;
  if (!currentUser || !db) return;
  if (unsubActiveDay) unsubActiveDay();

  const dayRef = doc(db, "users", currentUser.uid, "days", ds);
  unsubActiveDay = onSnapshot(dayRef, (snap) => {
    if (!snap.exists()) {
      const localDay = window.ensureDay(ds);
      const hasItems = window.AppStore.MEAL_NAMES.some(m => (localDay[m] || []).length > 0);
      if (hasItems) {
        window.syncDayToCloud(ds, localDay);
      }
      return;
    }
    const remoteDay = snap.data();
    const localDay = window.ensureDay(ds);
    if ((remoteDay.updatedAt || 0) > (localDay.updatedAt || 0)) {
      window.AppStore.isRemoteUpdate = true;
      window.AppStore.state.days[ds] = {
        "Desayuno": remoteDay["Desayuno"] || [],
        "Almuerzo": remoteDay["Almuerzo"] || [],
        "Once / Colación": remoteDay["Once / Colación"] || [],
        "Cena": remoteDay["Cena"] || [],
        updatedAt: remoteDay.updatedAt
      };
      window.AppStore.saveLocalOnly();
      if (window.AppStore.activeDate === ds) {
        window.renderDailyView?.();
      }
      window.AppStore.isRemoteUpdate = false;
      window.showToast?.("☁️ Día sincronizado");
    }
  });
};

async function pullRecentDaysHistory(uid) {
  try {
    const snap = await getDocs(collection(db, "users", uid, "days"));
    let updated = false;
    snap.forEach(d => {
      const ds = d.id;
      const remoteDay = d.data();
      const localDay = window.ensureDay(ds);
      if ((remoteDay.updatedAt || 0) > (localDay.updatedAt || 0)) {
        window.AppStore.state.days[ds] = {
          "Desayuno": remoteDay["Desayuno"] || [],
          "Almuerzo": remoteDay["Almuerzo"] || [],
          "Once / Colación": remoteDay["Once / Colación"] || [],
          "Cena": remoteDay["Cena"] || [],
          updatedAt: remoteDay.updatedAt
        };
        updated = true;
      }
    });
    if (updated) {
      window.AppStore.saveLocalOnly();
      window.renderDailyView?.();
    }
  } catch (e) {
    console.error("Error cargando historial:", e);
  }
}

window.syncMetaToCloud = async (metaObj) => {
  if (!currentUser || !db) return;
  try {
    await setDoc(doc(db, "users", currentUser.uid, "meta", "profile"), metaObj, { merge: true });
  } catch (e) {
    console.error("Error syncMeta:", e);
  }
};

window.syncDayToCloud = async (ds, dayObj) => {
  if (!currentUser || !db) return;
  try {
    await setDoc(doc(db, "users", currentUser.uid, "days", ds), dayObj, { merge: true });
  } catch (e) {
    console.error("Error syncDay:", e);
  }
};

function initCloud() {
  const cfg = getConfig();
  if (!cfg || !cfg.apiKey) return false;
  try {
    const app = getApps().length ? getApps()[0] : initializeApp(cfg);
    auth = getAuth(app);
    db = getFirestore(app);
    onAuthStateChanged(auth, async (u) => {
      currentUser = u;
      const dot = document.getElementById("syncDot");
      const txt = document.getElementById("syncText");
      const btn = document.getElementById("btnFirebaseAuth");
      const uidBox = document.getElementById("uidDisplayBox");

      if (u) {
        dot.classList.add("online");
        txt.textContent = u.email ? u.email.split("@")[0] : "Nube activa";
        btn.textContent = "Cerrar sesión";
        if (uidBox) {
          uidBox.style.display = "block";
          uidBox.textContent = `Tu UID para el servidor MCP: ${u.uid}`;
        }
        bindMetaListener(u.uid);
        await pullRecentDaysHistory(u.uid);
        window.watchCloudDay(watchedDate || window.AppStore.activeDate);
      } else {
        dot.classList.remove("online");
        txt.textContent = "Modo local";
        btn.textContent = "☁️ Conectar Google";
        if (uidBox) uidBox.style.display = "none";
        if (unsubMeta) unsubMeta();
        if (unsubActiveDay) unsubActiveDay();
      }
    });
    return true;
  } catch (e) {
    console.error("Error initCloud:", e);
    return false;
  }
}

async function signInGoogle() {
  if (!auth && !initCloud()) {
    document.getElementById("firebaseModal").classList.add("open");
    return;
  }
  const provider = new GoogleAuthProvider();
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    await signInWithRedirect(auth, provider);
  }
}

document.getElementById("btnFirebaseAuth").addEventListener("click", () => {
  if (currentUser && auth) signOut(auth);
  else signInGoogle();
});

document.getElementById("btnConfigFirebase").addEventListener("click", () => {
  const ex = getConfig();
  if (ex) document.getElementById("firebaseConfigInput").value = JSON.stringify(ex, null, 2);
  document.getElementById("firebaseModal").classList.add("open");
});

document.getElementById("btnSaveFirebaseConfig").addEventListener("click", () => {
  try {
    const cfg = parseLooseConfig(document.getElementById("firebaseConfigInput").value);
    if (!cfg.apiKey || !cfg.projectId) throw new Error("Incompleto");
    localStorage.setItem(FB_CFG_KEY, JSON.stringify(cfg));
    window.closeModal("firebaseModal");
    initCloud();
    signInGoogle();
  } catch (e) {
    window.showToast?.("❌ Config inválida");
  }
});

document.getElementById("btnClearFirebaseConfig").addEventListener("click", () => {
  localStorage.removeItem(FB_CFG_KEY);
  window.closeModal("firebaseModal");
  window.showToast?.("Configuración borrada");
});

initCloud();
