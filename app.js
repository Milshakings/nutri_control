(function () {
  const STORAGE_KEY = "nutricontrol_fit_v6_modular";
  const VITAMIN_META = [
    { key: "vitA", label: "Vitamina A", unit: "mcg", idr: 900 },
    { key: "vitB", label: "Complejo B", unit: "%", idr: 100 },
    { key: "vitC", label: "Vitamina C", unit: "mg", idr: 90 },
    { key: "vitD", label: "Vitamina D", unit: "mcg", idr: 15 },
    { key: "vitE", label: "Vitamina E", unit: "mg", idr: 15 },
    { key: "vitK", label: "Vitamina K", unit: "mcg", idr: 120 }
  ];
  const MEAL_NAMES = ["Desayuno", "Almuerzo", "Once / Colación", "Cena"];

  function uidItem() {
    return "it_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function todayISO() {
    const d = new Date();
    const offset = d.getTimezoneOffset();
    return new Date(d.getTime() - offset * 60000).toISOString().split("T")[0];
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem("nutricontrol_fit_v5");
      if (raw) {
        const p = JSON.parse(raw);
        return {
          theme: p.theme || "citrus-dark",
          goals: p.goals || { kcal: 2420, prot: 144, fat: 72, carb: 299 },
          days: p.days || {},
          savedFoods: p.savedFoods || [],
          metaUpdatedAt: p.metaUpdatedAt || p.updatedAt || 0
        };
      }
    } catch (e) {}
    return {
      theme: "citrus-dark",
      goals: { kcal: 2420, prot: 144, fat: 72, carb: 299 },
      days: {},
      savedFoods: [],
      metaUpdatedAt: Date.now()
    };
  }

  window.AppStore = {
    state: loadState(),
    activeDate: todayISO(),
    clipboardFood: null,
    clipboardMeal: null,
    clipboardDay: null,
    charts: {},
    isRemoteUpdate: false,
    uidItem,
    MEAL_NAMES,
    VITAMIN_META,

    saveLocalOnly() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (e) {}
    },

    saveMeta(pushCloud = true) {
      this.state.metaUpdatedAt = Date.now();
      this.saveLocalOnly();
      if (pushCloud && !this.isRemoteUpdate && typeof window.syncMetaToCloud === "function") {
        window.syncMetaToCloud({
          theme: this.state.theme,
          goals: this.state.goals,
          savedFoods: this.state.savedFoods,
          updatedAt: this.state.metaUpdatedAt
        });
      }
    },

    saveDay(ds, pushCloud = true) {
      const dayObj = ensureDay(ds);
      dayObj.updatedAt = Date.now();
      this.saveLocalOnly();
      if (pushCloud && !this.isRemoteUpdate && typeof window.syncDayToCloud === "function") {
        window.syncDayToCloud(ds, dayObj);
      }
    }
  };

  function showToast(msg) {
    const t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => t.classList.remove("show"), 2500);
  }
  window.showToast = showToast;

  function ensureDay(ds) {
    if (!window.AppStore.state.days[ds]) {
      window.AppStore.state.days[ds] = {
        "Desayuno": [],
        "Almuerzo": [],
        "Once / Colación": [],
        "Cena": [],
        updatedAt: 0
      };
    }
    MEAL_NAMES.forEach(m => {
      if (!Array.isArray(window.AppStore.state.days[ds][m])) {
        window.AppStore.state.days[ds][m] = [];
      }
      window.AppStore.state.days[ds][m].forEach(it => {
        if (!it.id) it.id = uidItem();
        if (!it.source) it.source = "pwa";
      });
    });
    return window.AppStore.state.days[ds];
  }
  window.ensureDay = ensureDay;

  function applyTheme(theme) {
    const valid = ["citrus-dark", "volt-neon", "fire-cobalt", "sunset-runner"];
    const chosen = valid.includes(theme) ? theme : "citrus-dark";
    window.AppStore.state.theme = chosen;
    document.documentElement.setAttribute("data-theme", chosen);
    const sel = document.getElementById("themeSelect");
    if (sel) sel.value = chosen;
  }
  window.applyTheme = applyTheme;

  document.getElementById("themeSelect").addEventListener("change", (e) => {
    applyTheme(e.target.value);
    window.AppStore.saveMeta();
    renderCharts();
  });

  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
      btn.classList.add("active");
      const target = document.getElementById(btn.dataset.tab);
      if (target) target.classList.add("active");
      if (btn.dataset.tab === "tab-graficos") renderCharts();
      if (btn.dataset.tab === "tab-historial") renderHistoryTable();
    });
  });

  function setActiveDate(ds) {
    window.AppStore.activeDate = ds;
    document.getElementById("activeDateInput").value = ds;
    const [y, m, d] = ds.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    const label = dt.toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "short", year: "numeric" });
    document.getElementById("humanDateLabel").textContent = label.charAt(0).toUpperCase() + label.slice(1);
    renderDailyView();
    if (typeof window.watchCloudDay === "function") {
      window.watchCloudDay(ds);
    }
  }
  window.setActiveDate = setActiveDate;

  function shiftDate(days) {
    const [y, m, d] = window.AppStore.activeDate.split("-").map(Number);
    const dt = new Date(y, m - 1, d + days);
    setActiveDate(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`);
  }

  document.getElementById("btnPrevDay").addEventListener("click", () => shiftDate(-1));
  document.getElementById("btnNextDay").addEventListener("click", () => shiftDate(1));
  document.getElementById("btnToday").addEventListener("click", () => setActiveDate(todayISO()));
  document.getElementById("activeDateInput").addEventListener("change", (e) => { if (e.target.value) setActiveDate(e.target.value); });

  document.getElementById("btnCopyDayMenu").addEventListener("click", () => {
    window.AppStore.clipboardDay = JSON.parse(JSON.stringify(ensureDay(window.AppStore.activeDate)));
    showToast("📋 Menú completo del día copiado");
  });

  document.getElementById("btnPasteDayMenu").addEventListener("click", () => {
    if (!window.AppStore.clipboardDay) return showToast("⚠️ Primero copia un día");
    const target = ensureDay(window.AppStore.activeDate);
    MEAL_NAMES.forEach(m => {
      const cloned = JSON.parse(JSON.stringify(window.AppStore.clipboardDay[m] || [])).map(x => ({
        ...x,
        id: uidItem(),
        source: "pwa"
      }));
      target[m].push(...cloned);
    });
    window.AppStore.saveDay(window.AppStore.activeDate);
    renderDailyView();
    showToast("📥 Menú pegado");
  });

  function getDayTotals(ds) {
    const day = ensureDay(ds);
    const tot = { grams: 0, kcal: 0, prot: 0, fat: 0, carb: 0, vitA: 0, vitB: 0, vitC: 0, vitD: 0, vitE: 0, vitK: 0 };
    MEAL_NAMES.forEach(m => {
      (day[m] || []).forEach(it => {
        tot.grams += Number(it.grams || 0);
        tot.kcal += Number(it.kcal || 0);
        tot.prot += Number(it.prot || 0);
        tot.fat += Number(it.fat || 0);
        tot.carb += Number(it.carb || 0);
        VITAMIN_META.forEach(v => { tot[v.key] += Number(it[v.key] || 0); });
      });
    });
    return tot;
  }

  function renderDailyView() {
    const tot = getDayTotals(window.AppStore.activeDate);
    const g = window.AppStore.state.goals;

    const kcalDiff = g.kcal - tot.kcal;
    const kcalPct = g.kcal > 0 ? Math.round((tot.kcal / g.kcal) * 100) : 0;
    document.getElementById("heroConsumed").textContent = Math.round(tot.kcal).toLocaleString("es-CL");
    document.getElementById("heroGoal").textContent = Math.round(g.kcal).toLocaleString("es-CL");
    document.getElementById("heroPercent").textContent = `${kcalPct}%`;
    document.getElementById("heroGrams").textContent = Math.round(tot.grams).toLocaleString("es-CL");

    const fill = document.getElementById("heroBarFill");
    fill.style.width = `${Math.min(100, kcalPct)}%`;
    const box = document.getElementById("heroStatusBox");

    if (kcalDiff >= 0) {
      fill.classList.remove("over");
      box.classList.remove("over");
      document.getElementById("heroStatusText").textContent = `Margen disponible: ${Math.round(kcalDiff).toLocaleString("es-CL")} kcal respecto a tu referencia.`;
    } else {
      fill.classList.add("over");
      box.classList.add("over");
      document.getElementById("heroStatusText").textContent = `Superávit del día: +${Math.abs(Math.round(kcalDiff)).toLocaleString("es-CL")} kcal sobre tu referencia.`;
    }

    document.getElementById("heroMacroSummary").textContent = `P: ${tot.prot.toFixed(1)}g · G: ${tot.fat.toFixed(1)}g · C: ${tot.carb.toFixed(1)}g`;

    updateMacroBar("prot", tot.prot, g.prot);
    updateMacroBar("fat", tot.fat, g.fat);
    updateMacroBar("carb", tot.carb, g.carb);

    document.getElementById("vitaminsBarsGrid").innerHTML = VITAMIN_META.map(v => {
      const val = tot[v.key];
      const pct = Math.round((val / v.idr) * 100);
      const diff = v.idr - val;
      const st = diff >= 0 ? `Restan ${diff.toFixed(1)} ${v.unit}` : `+${Math.abs(diff).toFixed(1)} ${v.unit} sobre IDR`;
      return `
        <div class="bar-card">
          <div class="bar-head"><span style="color:var(--vit-color);">${v.label}</span><span><strong>${val.toFixed(1)}</strong> / ${v.idr}${v.unit}</span></div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, pct)}%; background:var(--vit-color);"></div></div>
          <div class="bar-foot"><span>${st}</span><span>${pct}%</span></div>
        </div>
      `;
    }).join("");

    renderMealsList();
    renderSavedDatalist();
  }
  window.renderDailyView = renderDailyView;

  function updateMacroBar(prefix, val, goal) {
    const pct = goal > 0 ? Math.round((val / goal) * 100) : 0;
    const diff = goal - val;
    document.getElementById(`${prefix}Val`).textContent = val.toFixed(1);
    document.getElementById(`${prefix}Goal`).textContent = Math.round(goal);
    document.getElementById(`${prefix}Bar`).style.width = `${Math.min(100, pct)}%`;
    document.getElementById(`${prefix}Pct`).textContent = `${pct}%`;
    document.getElementById(`${prefix}Status`).textContent = diff >= 0 ? `Restan ${diff.toFixed(1)} g` : `+${Math.abs(diff).toFixed(1)} g sobre ref.`;
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }

  function renderMealsList() {
    const day = ensureDay(window.AppStore.activeDate);
    document.getElementById("mealsContainer").innerHTML = MEAL_NAMES.map(meal => {
      const items = day[meal] || [];
      const mealKcal = items.reduce((s, x) => s + Number(x.kcal || 0), 0);
      const mealProt = items.reduce((s, x) => s + Number(x.prot || 0), 0);

      const rows = items.length === 0
        ? `<div style="font-size:0.78rem; color:var(--text-muted); padding:8px 0;">Sin alimentos registrados.</div>`
        : items.map((it, idx) => `
          <div class="food-item">
            <div class="food-top">
              <div>
                <div class="food-name">
                  ${escapeHtml(it.name)} <span style="color:var(--accent-2);">(${it.grams} g)</span>
                  ${it.source === "mcp" ? `<span class="source-tag">MCP</span>` : ""}
                </div>
                <div class="food-meta"><strong>${Math.round(it.kcal)} kcal</strong> · P: ${Number(it.prot).toFixed(1)}g · G: ${Number(it.fat).toFixed(1)}g · C: ${Number(it.carb).toFixed(1)}g</div>
              </div>
            </div>
            <div class="food-actions">
              <button class="btn btn-sm" type="button" onclick="openEditFood('${meal}', ${idx})">✏️ Editar g/datos</button>
              <button class="btn btn-sm" type="button" onclick="copySingleFood('${meal}', ${idx})">📋 Copiar</button>
              <button class="btn btn-sm btn-danger" type="button" onclick="deleteFood('${meal}', ${idx})">🗑️</button>
            </div>
          </div>
        `).join("");

      return `
        <div class="meal-box">
          <div class="meal-header">
            <div>
              <div class="card-title" style="font-size:1.05rem;">${meal}</div>
              <div style="font-size:0.73rem; color:var(--text-muted); font-weight:600;">${Math.round(mealKcal)} kcal · ${mealProt.toFixed(1)}g prot</div>
            </div>
            <div style="display:flex; gap:4px;">
              <button class="btn btn-sm" type="button" onclick="copyMealBlock('${meal}')">📋 Copiar</button>
              <button class="btn btn-sm" type="button" onclick="pasteIntoMeal('${meal}')">📥 Pegar</button>
            </div>
          </div>
          ${rows}
        </div>
      `;
    }).join("");
  }

  window.deleteFood = (meal, idx) => {
    ensureDay(window.AppStore.activeDate)[meal].splice(idx, 1);
    window.AppStore.saveDay(window.AppStore.activeDate);
    renderDailyView();
    showToast("🗑️ Eliminado");
  };

  window.copySingleFood = (meal, idx) => {
    window.AppStore.clipboardFood = JSON.parse(JSON.stringify(ensureDay(window.AppStore.activeDate)[meal][idx]));
    window.AppStore.clipboardMeal = null;
    showToast("📋 Alimento copiado");
  };

  window.copyMealBlock = (meal) => {
    window.AppStore.clipboardMeal = JSON.parse(JSON.stringify(ensureDay(window.AppStore.activeDate)[meal] || []));
    window.AppStore.clipboardFood = null;
    showToast(`📋 ${meal} copiado`);
  };

  window.pasteIntoMeal = (meal) => {
    const target = ensureDay(window.AppStore.activeDate)[meal];
    if (window.AppStore.clipboardFood) {
      target.push({ ...JSON.parse(JSON.stringify(window.AppStore.clipboardFood)), id: uidItem(), source: "pwa" });
      window.AppStore.saveDay(window.AppStore.activeDate);
      renderDailyView();
      showToast(`📥 Pegado en ${meal}`);
    } else if (window.AppStore.clipboardMeal && window.AppStore.clipboardMeal.length) {
      const cloned = JSON.parse(JSON.stringify(window.AppStore.clipboardMeal)).map(x => ({ ...x, id: uidItem(), source: "pwa" }));
      target.push(...cloned);
      window.AppStore.saveDay(window.AppStore.activeDate);
      renderDailyView();
      showToast(`📥 ${cloned.length} ítems pegados en ${meal}`);
    } else {
      showToast("⚠️ Nada copiado aún");
    }
  };

  let editingSnapshot = null;
  window.openEditFood = (meal, idx) => {
    const it = ensureDay(window.AppStore.activeDate)[meal][idx];
    editingSnapshot = JSON.parse(JSON.stringify(it));
    document.getElementById("editMealKey").value = meal;
    document.getElementById("editFoodIndex").value = idx;
    document.getElementById("editName").value = it.name;
    document.getElementById("editGrams").value = it.grams;
    document.getElementById("editKcal").value = Math.round(it.kcal);
    document.getElementById("editProt").value = it.prot;
    document.getElementById("editFat").value = it.fat;
    document.getElementById("editCarb").value = it.carb;
    VITAMIN_META.forEach(v => {
      document.getElementById("edit" + v.key.charAt(0).toUpperCase() + v.key.slice(1)).value = it[v.key] || 0;
    });
    document.getElementById("editFoodModal").classList.add("open");
  };

  document.getElementById("editGrams").addEventListener("input", (e) => {
    const g = parseFloat(e.target.value);
    if (!editingSnapshot || !g || g <= 0 || !editingSnapshot.grams) return;
    const r = g / editingSnapshot.grams;
    document.getElementById("editKcal").value = Math.round(editingSnapshot.kcal * r);
    document.getElementById("editProt").value = (editingSnapshot.prot * r).toFixed(1);
    document.getElementById("editFat").value = (editingSnapshot.fat * r).toFixed(1);
    document.getElementById("editCarb").value = (editingSnapshot.carb * r).toFixed(1);
    VITAMIN_META.forEach(v => {
      document.getElementById("edit" + v.key.charAt(0).toUpperCase() + v.key.slice(1)).value = ((editingSnapshot[v.key] || 0) * r).toFixed(1);
    });
  });

  document.getElementById("btnSaveEditedFood").addEventListener("click", () => {
    const meal = document.getElementById("editMealKey").value;
    const idx = Number(document.getElementById("editFoodIndex").value);
    const updated = {
      id: editingSnapshot?.id || uidItem(),
      source: editingSnapshot?.source || "pwa",
      name: document.getElementById("editName").value.trim() || "Alimento",
      grams: parseFloat(document.getElementById("editGrams").value) || 100,
      kcal: parseFloat(document.getElementById("editKcal").value) || 0,
      prot: parseFloat(document.getElementById("editProt").value) || 0,
      fat: parseFloat(document.getElementById("editFat").value) || 0,
      carb: parseFloat(document.getElementById("editCarb").value) || 0
    };
    VITAMIN_META.forEach(v => {
      updated[v.key] = parseFloat(document.getElementById("edit" + v.key.charAt(0).toUpperCase() + v.key.slice(1)).value) || 0;
    });
    ensureDay(window.AppStore.activeDate)[meal][idx] = updated;
    window.AppStore.saveDay(window.AppStore.activeDate);
    renderDailyView();
    closeModal("editFoodModal");
    showToast("✅ Cambios guardados");
  });

  window.closeModal = (id) => document.getElementById(id).classList.remove("open");

  let selectedSaved = null;
  function renderSavedDatalist() {
    const list = window.AppStore.state.savedFoods;
    document.getElementById("savedCount").textContent = list.length;
    document.getElementById("savedFoodsDatalist").innerHTML = list.map(f => `<option value="${escapeHtml(f.name)}"></option>`).join("");
  }

  function fillFormFromBase100(base, grams) {
    const f = grams / 100;
    document.getElementById("foodProt").value = (base.prot100 * f).toFixed(1);
    document.getElementById("foodFat").value = (base.fat100 * f).toFixed(1);
    document.getElementById("foodCarb").value = (base.carb100 * f).toFixed(1);
    document.getElementById("foodKcal").value = Math.round(base.kcal100 * f);
    VITAMIN_META.forEach(v => {
      document.getElementById(v.key).value = ((base[v.key + "100"] || 0) * f).toFixed(1);
    });
  }

  document.getElementById("foodName").addEventListener("input", (e) => {
    const val = e.target.value.trim().toLowerCase();
    const found = window.AppStore.state.savedFoods.find(f => f.name.toLowerCase() === val);
    selectedSaved = found || null;
    if (found) {
      const g = parseFloat(document.getElementById("foodGrams").value) || 100;
      document.getElementById("foodGrams").value = g;
      fillFormFromBase100(found, g);
    }
  });

  document.getElementById("foodGrams").addEventListener("input", (e) => {
    const g = parseFloat(e.target.value);
    if (selectedSaved && g > 0) fillFormFromBase100(selectedSaved, g);
  });

  document.getElementById("addFoodForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const meal = document.getElementById("foodMeal").value;
    const name = document.getElementById("foodName").value.trim();
    const grams = parseFloat(document.getElementById("foodGrams").value) || 100;
    const prot = parseFloat(document.getElementById("foodProt").value) || 0;
    const fat = parseFloat(document.getElementById("foodFat").value) || 0;
    const carb = parseFloat(document.getElementById("foodCarb").value) || 0;
    const rawKcal = parseFloat(document.getElementById("foodKcal").value);
    const kcal = !isNaN(rawKcal) && rawKcal > 0 ? rawKcal : Math.round(prot * 4 + fat * 9 + carb * 4);

    const entry = { id: uidItem(), source: "pwa", name, grams, prot, fat, carb, kcal };
    VITAMIN_META.forEach(v => { entry[v.key] = parseFloat(document.getElementById(v.key).value) || 0; });

    ensureDay(window.AppStore.activeDate)[meal].push(entry);
    window.AppStore.saveDay(window.AppStore.activeDate);

    if (document.getElementById("saveToLibraryCheck").checked && grams > 0) {
      const r = 100 / grams;
      const baseObj = { name, prot100: +(prot * r).toFixed(2), fat100: +(fat * r).toFixed(2), carb100: +(carb * r).toFixed(2), kcal100: +(kcal * r).toFixed(1) };
      VITAMIN_META.forEach(v => { baseObj[v.key + "100"] = +((entry[v.key] || 0) * r).toFixed(2); });
      const idx = window.AppStore.state.savedFoods.findIndex(x => x.name.toLowerCase() === name.toLowerCase());
      if (idx >= 0) window.AppStore.state.savedFoods[idx] = baseObj;
      else window.AppStore.state.savedFoods.push(baseObj);
      window.AppStore.saveMeta();
    }

    renderDailyView();
    e.target.reset();
    document.getElementById("foodMeal").value = meal;
    document.getElementById("saveToLibraryCheck").checked = true;
    selectedSaved = null;
    showToast(`✅ ${name} agregado`);
  });

  document.getElementById("btnManageSaved").addEventListener("click", () => {
    const list = window.AppStore.state.savedFoods;
    document.getElementById("savedFoodsList").innerHTML = list.length === 0
      ? `<p style="font-size:0.82rem; color:var(--text-muted);">Sin productos guardados aún.</p>`
      : list.map((f, i) => `
        <div class="food-item" style="flex-direction:row; justify-content:space-between; align-items:center;">
          <div>
            <div class="food-name">${escapeHtml(f.name)}</div>
            <div class="food-meta">100g: ${Math.round(f.kcal100)} kcal · P:${f.prot100}g · G:${f.fat100}g · C:${f.carb100}g</div>
          </div>
          <button class="btn btn-sm btn-danger" type="button" onclick="removeSavedFood(${i})">🗑️</button>
        </div>
      `).join("");
    document.getElementById("savedFoodsModal").classList.add("open");
  });

  window.removeSavedFood = (i) => {
    window.AppStore.state.savedFoods.splice(i, 1);
    window.AppStore.saveMeta();
    renderSavedDatalist();
    document.getElementById("btnManageSaved").click();
  };

  function recalcFitGoals() {
    const sex = document.getElementById("calcSex").value;
    const age = parseFloat(document.getElementById("calcAge").value) || 39;
    const weight = parseFloat(document.getElementById("calcWeight").value) || 80;
    const height = parseFloat(document.getElementById("calcHeight").value) || 179;
    const act = parseFloat(document.getElementById("calcActivity").value) || 1.4;
    const goal = document.getElementById("calcGoal").value;
    const protKg = parseFloat(document.getElementById("calcProtKg").value) || 1.8;
    const fatKg = parseFloat(document.getElementById("calcFatKg").value) || 0.9;

    const tmb = 10 * weight + 6.25 * height - 5 * age + (sex === "male" ? 5 : -161);
    let kcal = tmb * act;
    if (goal === "cut") kcal *= 0.82;
    if (goal === "bulk") kcal *= 1.12;
    kcal = Math.round(kcal);
    const prot = Math.round(weight * protKg);
    const fat = Math.round(weight * fatKg);
    const carb = Math.max(0, Math.round((kcal - (prot * 4 + fat * 9)) / 4));

    document.getElementById("calcResultText").textContent = `${kcal.toLocaleString("es-CL")} kcal · ${prot}g P · ${fat}g G · ${carb}g C`;
    return { kcal, prot, fat, carb };
  }

  ["calcSex", "calcAge", "calcWeight", "calcHeight", "calcActivity", "calcGoal", "calcProtKg", "calcFatKg"].forEach(id => {
    document.getElementById(id).addEventListener("input", recalcFitGoals);
  });

  document.getElementById("btnPresetUser").addEventListener("click", () => {
    document.getElementById("calcSex").value = "male";
    document.getElementById("calcAge").value = 39;
    document.getElementById("calcWeight").value = 80;
    document.getElementById("calcHeight").value = 179;
    document.getElementById("calcActivity").value = "1.4";
    document.getElementById("calcGoal").value = "maintain";
    document.getElementById("calcProtKg").value = 1.8;
    document.getElementById("calcFatKg").value = 0.9;
    recalcFitGoals();
  });

  function syncManualInputs() {
    const g = window.AppStore.state.goals;
    document.getElementById("manualKcal").value = g.kcal;
    document.getElementById("manualProt").value = g.prot;
    document.getElementById("manualFat").value = g.fat;
    document.getElementById("manualCarb").value = g.carb;
  }
  window.syncManualInputs = syncManualInputs;

  document.getElementById("btnApplyGoals").addEventListener("click", () => {
    window.AppStore.state.goals = recalcFitGoals();
    syncManualInputs();
    window.AppStore.saveMeta();
    renderDailyView();
    showToast("🎯 Referencia aplicada");
  });

  document.getElementById("btnSaveManualGoals").addEventListener("click", () => {
    window.AppStore.state.goals = {
      kcal: parseInt(document.getElementById("manualKcal").value) || 2420,
      prot: parseInt(document.getElementById("manualProt").value) || 144,
      fat: parseInt(document.getElementById("manualFat").value) || 72,
      carb: parseInt(document.getElementById("manualCarb").value) || 299
    };
    window.AppStore.saveMeta();
    renderDailyView();
    showToast("💾 Referencia guardada");
  });

  function renderCharts() {
    if (typeof Chart === "undefined") return;
    const tot = getDayTotals(window.AppStore.activeDate);
    const g = window.AppStore.state.goals;
    document.getElementById("chartDateBadge").textContent = window.AppStore.activeDate;

    const cs = getComputedStyle(document.documentElement);
    const accent = cs.getPropertyValue("--accent").trim();
    const accent2 = cs.getPropertyValue("--accent-2").trim();
    const muted = cs.getPropertyValue("--text-muted").trim();

    if (window.AppStore.charts.macros) window.AppStore.charts.macros.destroy();
    window.AppStore.charts.macros = new Chart(document.getElementById("chartMacros"), {
      type: "bar",
      data: {
        labels: ["Calorías (x10 kcal)", "Proteínas (g)", "Grasas (g)", "Carbohidratos (g)"],
        datasets: [
          { label: "Consumido", data: [+(tot.kcal / 10).toFixed(1), +tot.prot.toFixed(1), +tot.fat.toFixed(1), +tot.carb.toFixed(1)], backgroundColor: accent },
          { label: "Referencia", data: [+(g.kcal / 10).toFixed(1), g.prot, g.fat, g.carb], backgroundColor: "rgba(148,163,184,0.35)" }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: muted } } }, scales: { x: { ticks: { color: muted } }, y: { ticks: { color: muted } } } }
    });

    if (window.AppStore.charts.vitamins) window.AppStore.charts.vitamins.destroy();
    window.AppStore.charts.vitamins = new Chart(document.getElementById("chartVitamins"), {
      type: "bar",
      data: {
        labels: VITAMIN_META.map(v => v.label),
        datasets: [{ label: "% IDR Cubierta", data: VITAMIN_META.map(v => Math.round((tot[v.key] / v.idr) * 100)), backgroundColor: accent2 }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: muted } } }, scales: { x: { ticks: { color: muted } }, y: { beginAtZero: true, suggestedMax: 100, ticks: { color: muted } } } }
    });

    const dates10 = [];
    const [y, m, d] = window.AppStore.activeDate.split("-").map(Number);
    for (let i = 9; i >= 0; i--) {
      const dt = new Date(y, m - 1, d - i);
      dates10.push(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`);
    }

    if (window.AppStore.charts.history) window.AppStore.charts.history.destroy();
    window.AppStore.charts.history = new Chart(document.getElementById("chartHistory"), {
      type: "line",
      data: {
        labels: dates10.map(ds => ds.slice(5)),
        datasets: [
          { label: "Calorías", data: dates10.map(ds => Math.round(getDayTotals(ds).kcal)), borderColor: accent, backgroundColor: accent, tension: 0.25 },
          { label: "Referencia", data: dates10.map(() => g.kcal), borderColor: accent2, borderDash: [6, 6], pointRadius: 0 }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: muted } } }, scales: { x: { ticks: { color: muted } }, y: { beginAtZero: true, ticks: { color: muted } } } }
    });
  }

  function renderHistoryTable() {
    const tbody = document.getElementById("historyTableBody");
    const dates = Object.keys(window.AppStore.state.days).sort().reverse();
    if (!dates.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="color:var(--text-muted);">Sin días registrados.</td></tr>`;
      return;
    }
    tbody.innerHTML = dates.map(ds => {
      const t = getDayTotals(ds);
      const diff = window.AppStore.state.goals.kcal - t.kcal;
      const b = diff >= 0 ? `Margen ${Math.round(diff)} kcal` : `Superávit +${Math.abs(Math.round(diff))} kcal`;
      return `
        <tr>
          <td><strong>${ds}</strong></td>
          <td>${Math.round(t.kcal)} kcal</td>
          <td>${window.AppStore.state.goals.kcal} kcal</td>
          <td style="color:var(--accent-2); font-weight:700;">${b}</td>
          <td>${t.prot.toFixed(0)}g / ${t.fat.toFixed(0)}g / ${t.carb.toFixed(0)}g</td>
          <td><button class="btn btn-sm" type="button" onclick="jumpToDate('${ds}')">Ver</button></td>
        </tr>
      `;
    }).join("");
  }
  window.renderHistoryTable = renderHistoryTable;

  window.jumpToDate = (ds) => {
    setActiveDate(ds);
    document.querySelector('[data-tab="tab-diario"]').click();
  };

  document.getElementById("btnExportJson").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(window.AppStore.state, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `nutricontrol_${todayISO()}.json`;
    a.click();
  });

  document.getElementById("btnImportJson").addEventListener("click", () => document.getElementById("importFileInput").click());
  document.getElementById("importFileInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const imp = JSON.parse(r.result);
        if (imp && imp.goals && imp.days) {
          window.AppStore.state = imp;
          applyTheme(imp.theme || "citrus-dark");
          syncManualInputs();
          window.AppStore.saveMeta();
          Object.keys(imp.days).forEach(ds => window.AppStore.saveDay(ds));
          renderDailyView();
          renderHistoryTable();
          showToast("✅ Respaldo restaurado");
        }
      } catch (err) { showToast("❌ JSON inválido"); }
    };
    r.readAsText(file);
  });

  document.getElementById("btnExportCsv").addEventListener("click", () => {
    const rows = [["Fecha", "Comida", "Alimento", "Gramos", "Kcal", "Proteinas_g", "Grasas_g", "Carbohidratos_g", "Origen"]];
    Object.keys(window.AppStore.state.days).sort().forEach(ds => {
      MEAL_NAMES.forEach(m => {
        (window.AppStore.state.days[ds][m] || []).forEach(it => {
          rows.push([ds, m, `"${String(it.name).replace(/"/g, '""')}"`, it.grams, it.kcal, it.prot, it.fat, it.carb, it.source || "pwa"]);
        });
      });
    });
    const blob = new Blob([rows.map(r => r.join(",")).join("\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `nutricontrol_${todayISO()}.csv`;
    a.click();
  });

  // Inicialización de la UI
  applyTheme(window.AppStore.state.theme);
  syncManualInputs();
  recalcFitGoals();
  setActiveDate(window.AppStore.activeDate);

  // Registro de Service Worker estático para instalación PWA en Android
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    });
  }

  let deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    const b = document.getElementById("btnInstallPwa");
    b.style.display = "inline-flex";
    b.onclick = async () => {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      b.style.display = "none";
    };
  });
})();
