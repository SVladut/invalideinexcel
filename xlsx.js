(() => {
  "use strict";

  const encoder = new TextEncoder();
  const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const spreadsheetNs = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const officeRel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packageRel = "http://schemas.openxmlformats.org/package/2006/relationships";

  const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    }
    return value;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const value of bytes) {
      crc = (crc >>> 8) ^ crcTable[(crc ^ value) & 0xff];
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function view(size) {
    return new DataView(new ArrayBuffer(size));
  }

  // XLSX is a ZIP of XML parts. The entries use ZIP method 0 (stored).
  function zip(parts) {
    const files = [];
    const directory = [];
    let offset = 0;
    let directoryLength = 0;

    for (const [path, content] of Object.entries(parts)) {
      const name = encoder.encode(path);
      const data = encoder.encode(xmlHeader + content);
      const crc = crc32(data);
      const local = view(30);
      const central = view(46);

      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(12, 0x21, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true);

      central.setUint32(0, 0x02014b50, true);
      central.setUint16(4, 20, true);
      central.setUint16(6, 20, true);
      central.setUint16(14, 0x21, true);
      central.setUint32(16, crc, true);
      central.setUint32(20, data.length, true);
      central.setUint32(24, data.length, true);
      central.setUint16(28, name.length, true);
      central.setUint32(42, offset, true);

      files.push(local.buffer, name, data);
      directory.push(central.buffer, name);
      offset += local.byteLength + name.length + data.length;
      directoryLength += central.byteLength + name.length;
    }

    const end = view(22);
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, directory.length / 2, true);
    end.setUint16(10, directory.length / 2, true);
    end.setUint32(12, directoryLength, true);
    end.setUint32(16, offset, true);

    return new Blob([...files, ...directory, end.buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }

  function xmlText(text) {
    // Preserve literal Excel escape sequences and encode XML-incompatible characters.
    return text
      .replace(/_(?=x[0-9a-f]{4}_)/gi, "_x005F_")
      .replace(/[\u0000-\u0008\u000b-\u001f\ud800-\udfff\ufffe\uffff]/gu, (character) => {
        return "_x" + character.charCodeAt(0).toString(16).padStart(4, "0").toUpperCase() + "_";
      })
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function textCell(ref, value) {
    return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xmlText(value) + "</t></is></c>";
  }

  window.makeInventoryWorkbook = (inventory) => {
    const rows = ['<row r="1">' + textCell("A1", "Cod de bare") + textCell("B1", "Cantitate") + "</row>"];
    for (const [code, quantity] of inventory) {
      const row = rows.length + 1;
      rows.push('<row r="' + row + '">' + textCell("A" + row, code) +
        '<c r="B' + row + '" t="n"><v>' + quantity + "</v></c></row>");
    }

    return zip({
      "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        "</Types>",
      "_rels/.rels": '<Relationships xmlns="' + packageRel + '"><Relationship Id="rId1" Type="' +
        officeRel + '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      "xl/workbook.xml": '<workbook xmlns="' + spreadsheetNs + '" xmlns:r="' + officeRel + '">' +
        '<bookViews><workbookView/></bookViews><sheets><sheet name="Inventar" sheetId="1" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships xmlns="' + packageRel + '"><Relationship Id="rId1" Type="' +
        officeRel + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/worksheets/sheet1.xml": '<worksheet xmlns="' + spreadsheetNs + '">' +
        '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
        '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' +
        '<cols><col min="1" max="1" width="32" customWidth="1"/><col min="2" max="2" width="14" customWidth="1"/></cols>' +
        "<sheetData>" + rows.join("") + '</sheetData><autoFilter ref="A1:B' + rows.length + '"/></worksheet>',
    });
  };
})();
