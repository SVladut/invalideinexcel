(() => {
  "use strict";

  const storageKey = "inventar-cos:v1";
  const maxQuantity = 9_999_999_999_999;
  const scanDelay = 180;
  const numberFormat = new Intl.NumberFormat("ro-RO");

  const scanForm = document.querySelector("#scan-form");
  const barcode = document.querySelector("#barcode");
  const keyboard = document.querySelector("#keyboard");
  const status = document.querySelector("#status");
  const scanHelp = document.querySelector("#scan-help");
  const storageError = document.querySelector("#storage-error");
  const products = document.querySelector("#products");
  const empty = document.querySelector("#empty");
  const codeCount = document.querySelector("#code-count");
  const unitCount = document.querySelector("#unit-count");
  const exportButton = document.querySelector("#export");
  const editDialog = document.querySelector("#edit-dialog");
  const editCode = document.querySelector("#edit-code");
  const quantity = document.querySelector("#quantity");

  let inventory = new Map();
  let unsaved = false;
  let editingCode = null;
  let manual = false;
  let scanTimer;

  function report(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("error", isError);
    status.hidden = !message;
    scanHelp.hidden = Boolean(message);
  }

  function showStorageError() {
    storageError.textContent = "Salvarea locală este indisponibilă. Exportă inventarul înainte să închizi pagina.";
    storageError.hidden = false;
  }

  function readInventory() {
    try {
      const data = localStorage.getItem(storageKey);
      inventory = new Map(data === null ? [] : JSON.parse(data));
    } catch {
      showStorageError();
    }
  }

  function render() {
    const rows = document.createDocumentFragment();
    let total = 0n;

    for (const [code, count] of inventory) {
      total += BigInt(count);

      const row = document.createElement("li");
      row.className = "product";

      const label = document.createElement("span");
      label.className = "product-code";
      label.textContent = code;

      const button = document.createElement("button");
      button.type = "button";
      button.className = "quantity-button";
      button.dataset.code = code;
      button.setAttribute("aria-label", "Editează cantitatea pentru " + code + ", " + count + " bucăți");
      button.textContent = numberFormat.format(count);

      const unit = document.createElement("span");
      unit.className = "quantity-unit";
      unit.textContent = " buc.";
      button.append(unit);

      row.append(label, button);
      rows.append(row);
    }

    products.replaceChildren(rows);
    codeCount.textContent = numberFormat.format(inventory.size);
    unitCount.textContent = numberFormat.format(total);
    empty.hidden = inventory.size > 0;
    products.hidden = inventory.size === 0;
    exportButton.disabled = inventory.size === 0;
  }

  function updateInventory(change) {
    const update = () => {
      if (!unsaved) readInventory();
      const updated = change();
      if (updated) {
        try {
          localStorage.setItem(storageKey, JSON.stringify([...inventory]));
          unsaved = false;
          storageError.hidden = true;
        } catch {
          unsaved = true;
          showStorageError();
        }
      }
      render();
    };

    // Serialize writes from multiple tabs when Web Locks are available.
    if (navigator.locks) {
      return navigator.locks.request(storageKey, update);
    }
    update();
    return Promise.resolve();
  }

  function focusScanner() {
    barcode.focus({ preventScroll: true });
  }

  function submitScan() {
    window.clearTimeout(scanTimer);
    const code = barcode.value;
    barcode.value = "";
    focusScanner();
    if (!code.trim()) return;
    return updateInventory(() => {
      const count = (inventory.get(code) ?? 0) + 1;
      if (count > maxQuantity) {
        report("Cantitatea maximă a fost atinsă pentru " + code + ".", true);
        return false;
      }
      inventory.set(code, count);
      report("Adăugat " + code + " · " + numberFormat.format(count) + " buc.");
      return true;
    });
  }

  function scheduleScan() {
    window.clearTimeout(scanTimer);
    if (!manual && !editDialog.open && barcode.value) {
      // Some ScanWedge profiles send only the characters, without an Enter suffix.
      scanTimer = window.setTimeout(submitScan, scanDelay);
    }
  }

  keyboard.addEventListener("click", () => {
    manual = !manual;
    keyboard.setAttribute("aria-pressed", String(manual));
    barcode.inputMode = manual ? "text" : "none";
    scanHelp.textContent = manual ? "Introdu codul și apasă Adaugă." : "Apasă butonul fizic de scanare.";
    report("");
    focusScanner();
    scheduleScan();
  });

  scanForm.addEventListener("submit", (event) => {
    event.preventDefault();
    submitScan();
  });

  barcode.addEventListener("input", (event) => {
    if (!event.isComposing) scheduleScan();
  });
  barcode.addEventListener("compositionstart", () => window.clearTimeout(scanTimer));
  barcode.addEventListener("compositionend", scheduleScan);
  barcode.addEventListener("keydown", (event) => {
    if (manual || event.isComposing || !barcode.value) return;
    if (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey)) {
      event.preventDefault();
      submitScan();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (manual || editDialog.open || event.defaultPrevented || event.isComposing) return;
    if (document.activeElement === barcode || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key.length !== 1 || event.key === " ") return;

    // Physical keyboard output can arrive even when the barcode field has lost focus.
    event.preventDefault();
    focusScanner();
    barcode.value += event.key;
    scheduleScan();
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !manual && !editDialog.open) focusScanner();
  });

  document.addEventListener("click", () => {
    if (!manual && !editDialog.open && document.activeElement === document.body) focusScanner();
  });

  products.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-code]");
    if (!button) return;

    editingCode = button.dataset.code;
    editCode.textContent = editingCode;
    quantity.value = String(inventory.get(editingCode));
    window.clearTimeout(scanTimer);
    editDialog.showModal();
  });

  function changeQuantity(step) {
    const current = Number(quantity.value) || 0;
    quantity.value = String(Math.max(0, Math.min(maxQuantity, current + step)));
  }

  document.querySelector("#decrease-quantity").addEventListener("click", () => changeQuantity(-1));
  document.querySelector("#increase-quantity").addEventListener("click", () => changeQuantity(1));
  document.querySelector("#cancel-edit").addEventListener("click", () => editDialog.close());
  quantity.addEventListener("focus", () => quantity.select());

  editDialog.addEventListener("close", () => {
    if (editDialog.open) return;
    editingCode = null;
    focusScanner();
    scheduleScan();
  });

  document.querySelector("#edit-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const code = editingCode;
    const count = Number(quantity.value);
    if (!/^[0-9]{1,13}$/.test(quantity.value) || count > maxQuantity) return;

    editDialog.close();
    updateInventory(() => {
      if (!inventory.has(code)) {
        report("Codul a fost eliminat din listă.");
        return false;
      }
      if (count === 0) {
        inventory.delete(code);
        report("Eliminat " + code + ".");
      } else {
        inventory.set(code, count);
        report("Actualizat " + code + " · " + numberFormat.format(count) + " buc.");
      }
      return true;
    });
  });

  window.addEventListener("storage", (event) => {
    if (!unsaved && (event.key === storageKey || event.key === null)) {
      readInventory();
      render();
    }
  });

  exportButton.addEventListener("click", async () => {
    if (!manual && barcode.value) await submitScan();
    const date = new Date();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const link = document.createElement("a");
    const url = URL.createObjectURL(window.makeInventoryWorkbook(inventory));

    link.href = url;
    link.download = "inventar-" + date.getFullYear() + "-" + month + "-" + day + ".xlsx";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    focusScanner();
  });

  readInventory();
  render();
  focusScanner();
})();
