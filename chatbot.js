(function () {
  const VITAMIN_KEYS = ["vitA", "vitB", "vitC", "vitD", "vitE", "vitK"];

  function normalizeText(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();
  }

  function detectMeal(text) {
    const t = normalizeText(text);
    if (/\b(desayuno|desayune|manana)\b/.test(t)) return "Desayuno";
    if (/\b(almuerzo|almorce|mediodia)\b/.test(t)) return "Almuerzo";
    if (/\b(once|colacion|merienda|tarde)\b/.test(t)) return "Once / Colación";
    if (/\b(cena|cene|noche)\b/.test(t)) return "Cena";
    return null;
  }

  function getSavedFoods() {
    return (window.AppStore && window.AppStore.state && window.AppStore.state.savedFoods) || [];
  }

  function findMatchingSavedFood(fragment) {
    const clean = normalizeText(fragment);
    if (!clean) return null;
    const list = getSavedFoods();

    // 1. Coincidencia exacta
    let found = list.find(f => normalizeText(f.name) === clean);
    if (found) return found;

    // 2. El fragmento contiene el nombre guardado o viceversa (priorizando el nombre más largo)
    const candidates = list
      .filter(f => {
        const fn = normalizeText(f.name);
        return fn.length >= 3 && (clean.includes(fn) || fn.includes(clean));
      })
      .sort((a, b) => b.name.length - a.name.length);

    return candidates[0] || null;
  }

  function parseInlineMacros(segment) {
    // Soporta formatos rápidos como: "Pollo 150g 35P 5G 0C" o "Yogurt 150g 120kcal 11P 0.5G 15C"
    const gramsMatch = segment.match(/(\d+(?:[.,]\d+)?)\s*(?:g|gr|gramos|ml)\b/i);
    const protMatch = segment.match(/(\d+(?:[.,]\d+)?)\s*(?:p|prot|proteinas?)\b/i);
    const fatMatch = segment.match(/(\d+(?:[.,]\d+)?)\s*(?:g|grasa|grasas|lip)\b/i);
    const carbMatch = segment.match(/(\d+(?:[.,]\d+)?)\s*(?:c|carb|carbohidratos?|hc)\b/i);
    const kcalMatch = segment.match(/(\d+(?:[.,]\d+)?)\s*(?:kcal|cal|calorias?)\b/i);

    // Evitar confundir "150g" (gramos) con "150G" (grasas) si solo apareció una vez
    let fatVal = null;
    const allGMatches = [...segment.matchAll(/(\d+(?:[.,]\d+)?)\s*g\b/gi)];
    if (fatMatch && !/^\d+(?:[.,]\d+)?\s*g\b/i.test(fatMatch[0])) {
      fatVal = parseFloat(fatMatch[1].replace(",", "."));
    } else if (allGMatches.length >= 2) {
      fatVal = parseFloat(allGMatches[1][1].replace(",", "."));
    }

    if (protMatch || carbMatch || kcalMatch) {
      const grams = gramsMatch ? parseFloat(gramsMatch[1].replace(",", ".")) : 100;
      const prot = protMatch ? parseFloat(protMatch[1].replace(",", ".")) : 0;
      const fat = fatVal !== null ? fatVal : 0;
      const carb = carbMatch ? parseFloat(carbMatch[1].replace(",", ".")) : 0;
      const kcal = kcalMatch
        ? parseFloat(kcalMatch[1].replace(",", "."))
        : Math.round(prot * 4 + fat * 9 + carb * 4);

      const cleanName = segment
        .replace(/(\d+(?:[.,]\d+)?)\s*(?:g|gr|gramos|ml|p|prot|proteinas?|grasa|grasas|lip|c|carb|carbohidratos?|hc|kcal|cal|calorias?)\b/gi, "")
        .replace(/[:|,|-]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();

      if (cleanName) {
        return {
          name: cleanName.charAt(0).toUpperCase() + cleanName.slice(1),
          grams,
          prot,
          fat,
          carb,
          kcal,
          vitA: 0, vitB: 0, vitC: 0, vitD: 0, vitE: 0, vitK: 0,
          isNewCustom: true
        };
      }
    }
    return null;
  }

  function buildItemFromSaved(saved, grams) {
    const factor = grams / 100;
    const item = {
      name: saved.name,
      grams: Math.round(grams * 10) / 10,
      prot: +(saved.prot100 * factor).toFixed(1),
      fat: +(saved.fat100 * factor).toFixed(1),
      carb: +(saved.carb100 * factor).toFixed(1),
      kcal: Math.round(saved.kcal100 * factor)
    };
    VITAMIN_KEYS.forEach(vk => {
      item[vk] = +((saved[vk + "100"] || 0) * factor).toFixed(1);
    });
    return item;
  }

  function processUserMessage(rawText) {
    const text = rawText.trim();
    const norm = normalizeText(text);

    // 1. Comando de ayuda
    if (/^(ayuda|help|comandos|\?)$/.test(norm)) {
      return {
        reply:
          "Puedes escribirme así (sin IA, usando tus propios alimentos guardados o etiquetas):\n" +
          "• \"Almuerzo: 200g pollo, 150g arroz, 50g palta\"\n" +
          "• \"Once: 190g yogurt protein 18P 0.5G 15C\" (si aún no está en tu biblioteca, lo guarda y lo agrega)\n" +
          "• \"Resumen\" o \"¿Cuánto me falta?\" para ver tu balance de hoy.\n" +
          "• \"Mis alimentos\" para listar tu biblioteca guardada."
      };
    }

    // 2. Consulta de resumen / balance del día
    if (/(resumen|cuanto me falta|como voy|balance|proteina|calorias hoy)/.test(norm) && !/\d+\s*(g|gr|gramos|ml|kcal)\b/.test(norm)) {
      const ds = window.AppStore.activeDate;
      const day = window.ensureDay(ds);
      const goals = window.AppStore.state.goals;
      let kcal = 0, prot = 0, fat = 0, carb = 0;
      window.AppStore.MEAL_NAMES.forEach(m => {
        (day[m] || []).forEach(it => {
          kcal += Number(it.kcal || 0);
          prot += Number(it.prot || 0);
          fat += Number(it.fat || 0);
          carb += Number(it.carb || 0);
        });
      });
      const diffKcal = Math.round(goals.kcal - kcal);
      const diffProt = +(goals.prot - prot).toFixed(1);
      const kcalMsg = diffKcal >= 0
        ? `Margen disponible: ${diffKcal} kcal`
        : `Superávit del día: +${Math.abs(diffKcal)} kcal`;
      const protMsg = diffProt >= 0
        ? `restan ${diffProt}g de proteína`
        : `+${Math.abs(diffProt)}g sobre tu ref. de proteína`;

      return {
        reply:
          `📊 Balance de ${ds}:\n` +
          `• Energía: ${Math.round(kcal)} / ${goals.kcal} kcal (${kcalMsg}).\n` +
          `• Macros: ${prot.toFixed(1)}g P (${protMsg}) · ${fat.toFixed(1)}g G · ${carb.toFixed(1)}g C.`
      };
    }

    // 3. Listar biblioteca guardada
    if (/^(mis alimentos|biblioteca|guardados)$/.test(norm)) {
      const list = getSavedFoods();
      if (!list.length) {
        return {
          reply: "Aún no tienes alimentos en tu biblioteca. Puedes enseñarme uno escribiendo por ejemplo:\n\"Almuerzo: Pechuga pollo 100g 31P 3.6G 0C\""
        };
      }
      const names = list.map(f => `• ${f.name} (${Math.round(f.kcal100)} kcal / ${f.prot100}g P por 100g)`).join("\n");
      return { reply: `📦 Tus alimentos guardados (base 100g):\n${names}` };
    }

    // 4. Parseo de alimentos en bloque
    const detectedMeal = detectMeal(text) || document.getElementById("foodMeal")?.value || "Almuerzo";

    // Quitar prefijo de comida ("Almuerzo:", "Hoy almorcé", etc.)
    let body = text
      .replace(/^(hoy\s+)?(desayuno|desayun[eé]|almuerzo|almorc[eé]|once\s*\/?\s*colaci[oó]n|once|colaci[oó]n|cena|cen[eé])\s*[:,-]?\s*/i, "")
      .trim();

    // Separar por comas, punto y coma, saltos de línea o " y " / " con "
    const parts = body
      .split(/[,;\n]+|\s+(?:y|con|más)\s+/i)
      .map(s => s.trim())
      .filter(Boolean);

    const matchedItems = [];
    const unknownParts = [];

    parts.forEach(part => {
      // Caso A: Viene con macros explícitos en el texto (ej: "Yogurt Colun 150g 11P 0.5G 15C")
      const inline = parseInlineMacros(part);
      if (inline) {
        matchedItems.push(inline);
        return;
      }

      // Caso B: Buscar en la biblioteca personal por 100g
      const gramsMatch = part.match(/(\d+(?:[.,]\d+)?)\s*(?:g|gr|gramos|ml)\b/i);
      const grams = gramsMatch ? parseFloat(gramsMatch[1].replace(",", ".")) : 100;
      const foodQuery = part
        .replace(/(\d+(?:[.,]\d+)?)\s*(?:g|gr|gramos|ml)\b/gi, "")
        .replace(/\bde\b/gi, " ")
        .replace(/\s+/g, " ")
        .trim();

      const saved = findMatchingSavedFood(foodQuery);
      if (saved) {
        matchedItems.push(buildItemFromSaved(saved, grams));
      } else if (foodQuery) {
        unknownParts.push({ raw: part, name: foodQuery, grams });
      }
    });

    if (!matchedItems.length && !unknownParts.length) {
      return {
        reply: "No alcancé a identificar alimentos. Escribe por ejemplo: \"Almuerzo: 200g pollo, 150g arroz\" o escribe \"ayuda\"."
      };
    }

    // Guardar los reconocidos directamente en el día activo
    const ds = window.AppStore.activeDate;
    const day = window.ensureDay(ds);
    let savedNewCount = 0;

    matchedItems.forEach(it => {
      const entry = {
        id: window.AppStore.uidItem(),
        source: "bot",
        name: it.name,
        grams: it.grams,
        kcal: it.kcal,
        prot: it.prot,
        fat: it.fat,
        carb: it.carb,
        vitA: it.vitA || 0,
        vitB: it.vitB || 0,
        vitC: it.vitC || 0,
        vitD: it.vitD || 0,
        vitE: it.vitE || 0,
        vitK: it.vitK || 0
      };
      day[detectedMeal].push(entry);

      // Si vino con macros inline nuevos, guardarlo automáticamente en la biblioteca (base 100g)
      if (it.isNewCustom && it.grams > 0) {
        const r = 100 / it.grams;
        const baseObj = {
          name: it.name,
          prot100: +(it.prot * r).toFixed(2),
          fat100: +(it.fat * r).toFixed(2),
          carb100: +(it.carb * r).toFixed(2),
          kcal100: +(it.kcal * r).toFixed(1),
          vitA100: 0, vitB100: 0, vitC100: 0, vitD100: 0, vitE100: 0, vitK100: 0
        };
        const idx = window.AppStore.state.savedFoods.findIndex(x => normalizeText(x.name) === normalizeText(it.name));
        if (idx >= 0) window.AppStore.state.savedFoods[idx] = baseObj;
        else window.AppStore.state.savedFoods.push(baseObj);
        savedNewCount++;
      }
    });

    if (matchedItems.length > 0) {
      window.AppStore.saveDay(ds);
      if (savedNewCount > 0) window.AppStore.saveMeta();
      window.renderDailyView?.();
    }

    const lines = [];
    if (matchedItems.length > 0) {
      const totalKcal = matchedItems.reduce((s, x) => s + x.kcal, 0);
      const totalProt = matchedItems.reduce((s, x) => s + x.prot, 0);
      lines.push(`✅ Agregado a **${detectedMeal}** (${ds}):`);
      matchedItems.forEach(it => {
        lines.push(`• ${it.name} (${it.grams}g) → ${Math.round(it.kcal)} kcal · ${it.prot}g P · ${it.fat}g G · ${it.carb}g C`);
      });
      lines.push(`Subtotal bloque: ${Math.round(totalKcal)} kcal · ${totalProt.toFixed(1)}g proteína.`);
      if (savedNewCount > 0) {
        lines.push(`📦 Guardado en tu biblioteca para futuras cargas automáticas.`);
      }
    }

    if (unknownParts.length > 0) {
      lines.push(`\n⚠️ No encontré en tu biblioteca: ${unknownParts.map(u => `"${u.name}"`).join(", ")}.`);
      const example = unknownParts[0];
      lines.push(`Enséñamelo en 1 línea así:\n"${detectedMeal}: ${example.name} ${example.grams}g 20P 5G 10C"`);
    }

    return { reply: lines.join("\n") };
  }

  function appendChatBubble(sender, text) {
    const log = document.getElementById("chatBotMessages");
    if (!log) return;
    const div = document.createElement("div");
    div.className = sender === "user" ? "chat-msg chat-user" : "chat-msg chat-bot";
    div.innerHTML = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
      .replace(/\n/g, "<br>");
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
  }

  function initChatbotUI() {
    const form = document.getElementById("chatBotForm");
    const input = document.getElementById("chatBotInput");
    if (!form || !input) return;

    document.querySelectorAll(".chat-chip").forEach(chip => {
      chip.addEventListener("click", () => {
        input.value = chip.dataset.prompt || "";
        input.focus();
      });
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const msg = input.value.trim();
      if (!msg) return;
      appendChatBubble("user", msg);
      input.value = "";
      const res = processUserMessage(msg);
      appendChatBubble("bot", res.reply);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initChatbotUI);
  } else {
    initChatbotUI();
  }
})();
