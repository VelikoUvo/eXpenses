'use strict';
// ------------------------------------------------------------------ izvoz u Excel (.xlsx) bez biblioteka
// xlsxMake([{ name, cols: [{ h, w, t: 'd'|'n'|'s' }], rows: [[...]] }]) → Uint8Array
// Datumi (Date) se upisuju kao pravi Excel datumi u formatu DD.MM.YYYY.; brojevi sa dve decimale.

const XLSX = (() => {
  const enc = new TextEncoder();
  const xe = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const colName = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const serial = d => (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) - Date.UTC(1899, 11, 30)) / 864e5;

  function sheetXml(sh) {
    const cols = sh.cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.w || 14}" customWidth="1"/>`).join('');
    const cell = (v, c, r, i) => {
      const ref = colName(i) + r;
      if (v == null || v === '') return '';
      if (v instanceof Date) return isNaN(v) ? '' : `<c r="${ref}" s="${c.t === 't' ? 4 : 2}"><v>${serial(v)}</v></c>`;
      if (typeof v === 'number') return isFinite(v) ? `<c r="${ref}" s="${Number.isInteger(v) ? 0 : 3}"><v>${Math.round(v * 1000) / 1000}</v></c>` : '';
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`;
    };
    const head = `<row r="1">${sh.cols.map((c, i) => `<c r="${colName(i)}1" t="inlineStr" s="1"><is><t>${xe(c.h)}</t></is></c>`).join('')}</row>`;
    const body = sh.rows.map((row, j) => `<row r="${j + 2}">${row.map((v, i) => cell(v, sh.cols[i], j + 2, i)).join('')}</row>`).join('');
    const last = colName(sh.cols.length - 1) + (sh.rows.length + 1);
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${head}${body}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`;
  }
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="DD.MM.YYYY."/><numFmt numFmtId="165" formatCode="HH:MM"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="4" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

  // ZIP bez kompresije (dovoljno za Excel)
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {
    const parts = [], central = []; let off = 0;
    for (const [name, text] of files) {
      const n = enc.encode(name), d = enc.encode(text), crc = crc32(d);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true);
      parts.push(new Uint8Array(h.buffer), n, d); central.push(new Uint8Array(c.buffer), n);
      off += 30 + n.length + d.length;
    }
    const csize = central.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
    const all = [...parts, ...central, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
    let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
    return out;
  }

  function make(sheets) {
    sheets.forEach(sh => { sh.name = tx(sh.name); sh.cols.forEach(c => { c.h = tx(c.h); }); });   // nazivi listova i kolona na jeziku aplikacije
    const files = [
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xe(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', styles],
      ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
    ];
    return zip(files);
  }
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  return { make, b64 };
})();

// računi + stavke u jedan .xlsx; na telefonu se deli (sačuvaj u Fajlove, Drive, pošalji mejlom…)
function exportXlsx() {
  loadRows();
  const rows = allRows.filter(r => !r.m.nonFiscal).sort((a, b) => rowTime(a) - rowTime(b));
  const cat = r => r.m.cat && Budget.cat(r.m.cat) ? tx(Budget.catName(r.m.cat)) : '';
  const shop = r => toLatin(String(r.m.shop || r.m.company || '').replace(/^\d{5,8}-\s*/, ''));
  const racuni = {
    name: 'Računi',
    cols: [{ h: 'Datum', w: 12 }, { h: 'Vreme', w: 7, t: 't' }, { h: 'Prodavac', w: 30 }, { h: 'Firma', w: 30 }, { h: 'Mesto', w: 16 }, { h: 'Kategorija', w: 18 },
      { h: `Iznos (${CUR()})`, w: 13 }, { h: 'Valuta', w: 7 }, { h: 'Iznos u valuti', w: 13 }, { h: 'Putovanje', w: 16 }, { h: 'Garancija do', w: 12 }, { h: 'Komentar', w: 30 }],
    rows: rows.map(r => {
      const t = rowTime(r), tr = Trips.of(r), w = Warranty.until(r.m, r.created);
      return [t, t, shop(r), toLatin(r.m.company || ''), toLatin(r.m.city || ''), cat(r), rowAmount(r), r.m.foreign ? r.m.currency : 'RSD', r.m.foreign ? r.m.origTotal : r.m.totalNum, tr ? tr.name : '', w, r.m.note || ''];
    }),
  };
  const stavke = { name: 'Stavke', cols: [{ h: 'Datum', w: 12 }, { h: 'Prodavac', w: 28 }, { h: 'Artikal', w: 40 }, { h: 'Količina', w: 9 }, { h: `Jedinična cena (${CUR()})`, w: 14 }, { h: `Iznos (${CUR()})`, w: 13 }, { h: 'Kategorija', w: 18 }, { h: 'Grupa (ishrana)', w: 18 }], rows: [] };
  for (const r of rows) for (const it of Food.items(r))
    stavke.rows.push([rowTime(r), shop(r), toLatin(it.name), it.qty || null, it.unit || null, it.rsd, it.cat ? tx(Budget.catName(it.cat)) : cat(r), Food.isFoodLine(it) ? tx(foodGroup(it.g)[1]) : '']);
  const name = `eXpenses-${datumTekst(new Date()).replace(/\.$/, '')}.xlsx`;
  A.shareFile(name, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', XLSX.b64(XLSX.make([racuni, stavke])));
  return { racuni: racuni.rows.length, stavke: stavke.rows.length };
}
