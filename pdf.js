/* Genera il PDF del rapporto di intervento: prima il riepilogo di tutte le
   check list della visita con le firme (unico punto da firmare), poi ogni
   check list compilata come allegato, con l'impostazione del modulo cartaceo.
   Documento protetto: solo stampa, niente modifiche.
   Usa jsPDF + jspdf-autotable, salvati nella cartella della app per
   funzionare anche senza linea. */
(function () {
  "use strict";

  var NOMI = { C: "C", NA: "NA", NE: "NE", NC: "NC" };

  function dataIt(iso, conOra) {
    var d = new Date(iso);
    var p = function (n) { return ("0" + n).slice(-2); };
    return p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear() +
      (conOra ? " " + p(d.getHours()) + ":" + p(d.getMinutes()) : "");
  }

  /* jsPDF con i font standard scrive solo caratteri dell'alfabeto latino:
     si normalizzano apostrofi tipografici e simboli rari. */
  function pulisci(s) {
    return String(s == null ? "" : s)
      .replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"')
      .replace(/…/g, "...").replace(/[–]/g, "-")
      .replace(/[^\x09\x0A\x0D\x20-\x7E -ÿ—€]/g, "");
  }

  /** Dimensioni dell'immagine dentro un riquadro, senza deformarla. */
  function adatta(img, w, h) {
    var r = Math.min(w / img.w, h / img.h);
    return { w: img.w * r, h: img.h * r };
  }


  function nuovoDoc(chiave, titolo, soggetto, azienda) {
    var JsPDF = window.jspdf.jsPDF;
    var protezione = "pa-" + String(chiave).replace(/[^a-zA-Z0-9]/g, "").slice(0, 16) + "-" + Date.now().toString(36);
    var doc = new JsPDF({ unit: "mm", format: "a4", compress: true,
      encryption: { userPassword: "", ownerPassword: protezione, userPermissions: ["print"] } });
    doc.setProperties({ title: pulisci(titolo), subject: pulisci(soggetto), author: pulisci(azienda), creator: "Check list manutenzione antincendio" });
    return doc;
  }
  var M = 12, W = 210 - 2 * M;
  var STILE = { font: "helvetica", fontSize: 9, cellPadding: 1.6, lineColor: 40, lineWidth: 0.2, textColor: 0 };

  function tabellaDati(doc, y, v, dataVerifica, impianto, numero) {
    var tecnici = v.tecnico + (v.altri ? ", " + v.altri : "");
    var body = [
      ["Cliente", pulisci(v.cliente), "Data verifica", dataIt(dataVerifica)],
      ["Sede / ubicazione", pulisci(v.ubicazione || "-"), impianto != null ? "Impianto" : "Rapporto n.", pulisci(impianto != null ? (impianto || "-") : numero)],
      (v.contratti && v.contratti.length
        ? ["Tecnici", pulisci(tecnici), "Contratto", pulisci(v.contratti.join(", "))]
        : ["Tecnici", { content: pulisci(tecnici), colSpan: 3 }])
    ];
    doc.autoTable({ startY: y, margin: { left: M, right: M }, theme: "grid", styles: STILE,
      columnStyles: { 0: { cellWidth: 34, fontStyle: "bold", fillColor: [238, 238, 238] }, 2: { cellWidth: 30, fontStyle: "bold", fillColor: [238, 238, 238] }, 3: { cellWidth: 34 } },
      body: body });
    return doc.lastAutoTable.finalY;
  }
  function conta(it) {
    var k = { C: 0, NA: 0, NE: 0, NC: 0, RNC: 0 };
    it.risposte.forEach(function (r) { if (k[r.e] !== undefined) k[r.e]++; if (r.e === "NC" && r.rnc) k.RNC++; });
    return k;
  }

  /** una check list compilata, dalla pagina corrente (senza firme) */
  function paginaChecklist(doc, azienda, v, it, l, dataVerifica, rifRapporto, nAllegato) {
    var y = 14;
    doc.setFont("helvetica", "bold"); doc.setFontSize(10.5);
    doc.text(pulisci(azienda), M, y);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
    doc.text(pulisci(l.modulo + " - Versione " + l.versione), 210 - M, y, { align: "right" });
    y += 6;
    doc.setFont("helvetica", "bold"); doc.setFontSize(14);
    doc.text("CHECK LIST DI CONTROLLO", M, y);
    doc.setFontSize(9); doc.setFont("helvetica", "normal");
    doc.text((nAllegato ? "Allegato " + nAllegato + " - " : "") + "Doc. n. " + it.documento, 210 - M, y, { align: "right" });
    y += 6;
    doc.setFont("helvetica", "bold"); doc.setFontSize(11.5);
    doc.text(pulisci(l.nome), M, y);
    if (l.norma) { doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(pulisci("Rif. norm.: " + l.norma), 210 - M, y, { align: "right" }); }
    y = tabellaDati(doc, y + 3, v, dataVerifica, it.identificativo || "") + 4;

    var X = "X";
    doc.autoTable({
      startY: y, margin: { left: M, right: M, bottom: 16 }, theme: "grid",
      head: [["N.", "DESCRIZIONE ATTIVITA'", "CONF.", "NON\nAPPLIC.", "NON\nESEG.", "NON\nCONF.", "ESITO\nATTIV.", "NOTE"]],
      body: l.voci.map(function (testo, i) {
        var r = it.risposte[i] || {}, parti = testo.split(" — ");
        return [String(i + 1), pulisci(parti[0]) + (parti[1] ? "\n" + pulisci(parti.slice(1).join(" - ")) : ""),
          r.e === "C" ? X : "", r.e === "NA" ? X : "", r.e === "NE" ? X : "", r.e === "NC" ? X : "", r.e === "NC" && r.rnc ? "RNC" : "", pulisci(r.nota || "")];
      }),
      styles: { font: "helvetica", fontSize: 8.2, cellPadding: 1.4, lineColor: 40, lineWidth: 0.2, textColor: 0, valign: "middle" },
      headStyles: { fillColor: [226, 226, 226], textColor: 0, fontSize: 6.2, halign: "center", fontStyle: "bold", cellPadding: 1 },
      columnStyles: { 0: { cellWidth: 8, halign: "center" }, 1: { cellWidth: "auto" },
        2: { cellWidth: 12.5, halign: "center", fontStyle: "bold" }, 3: { cellWidth: 12.5, halign: "center", fontStyle: "bold" },
        4: { cellWidth: 12.5, halign: "center", fontStyle: "bold" }, 5: { cellWidth: 12.5, halign: "center", fontStyle: "bold" },
        6: { cellWidth: 13, halign: "center", fontStyle: "bold" }, 7: { cellWidth: 42, fontSize: 7.6 } },
      didParseCell: function (h) { if (h.section === "body" && it.risposte[h.row.index] && it.risposte[h.row.index].e === "NC") h.cell.styles.fillColor = [251, 233, 229]; }
    });
    y = doc.lastAutoTable.finalY + 4;
    if (it.noteGenerali && it.noteGenerali.trim()) {
      doc.autoTable({ startY: y, margin: { left: M, right: M }, theme: "grid", head: [["NOTE"]], body: [[pulisci(it.noteGenerali.trim())]],
        styles: STILE, headStyles: { fillColor: [226, 226, 226], textColor: 0, fontSize: 7.5 } });
      y = doc.lastAutoTable.finalY + 4;
    }
    var k = conta(it);
    doc.setFontSize(8.5); doc.setFont("helvetica", "normal");
    doc.text("Riepilogo: C " + k.C + "   NA " + k.NA + "   NE " + k.NE + "   NC " + k.NC + (k.RNC ? " (di cui risolte " + k.RNC + ")" : ""), M, y + 2);
    if (rifRapporto) { doc.setFont("helvetica", "italic"); doc.text("Firme: vedi riepilogo del rapporto n. " + rifRapporto + ".", 210 - M, y + 2, { align: "right" }); }
  }

  /** riquadri firma in fondo: prima il tecnico responsabile, poi il cliente */
  function blocchiFirma(doc, y, v, firme, dataVerifica) {
    var hBox = 42, wBox = (W - 8) / 2;
    if (y + hBox + 22 > 297 - 16) { doc.addPage(); y = 18; }
    doc.setFontSize(9); doc.setFont("helvetica", "bold");
    doc.text("Data verifica: " + dataIt(dataVerifica), M, y);
    y += 3;
    [{ titolo: "Firma del tecnico responsabile", nome: v.tecnico, img: firme.tecnico, x: M },
     { titolo: "Firma del cliente", nome: firme.cliente_assente ? "" : firme.firmatario, img: firme.cliente, assente: firme.cliente_assente, x: M + wBox + 8 }]
    .forEach(function (f) {
      doc.setFont("helvetica", "bold"); doc.setFontSize(8.5);
      doc.text(f.titolo, f.x, y + 4);
      doc.setDrawColor(60); doc.setLineWidth(0.3);
      doc.rect(f.x, y + 6, wBox, hBox);
      if (f.img && f.img.src) {
        var a = adatta(f.img, wBox - 6, hBox - 6);
        doc.addImage(f.img.src, "PNG", f.x + (wBox - a.w) / 2, y + 6 + (hBox - a.h) / 2, a.w, a.h);
      } else if (f.assente) {
        doc.setFont("helvetica", "italic"); doc.setFontSize(9);
        doc.text("Cliente non presente alla firma", f.x + wBox / 2, y + 6 + hBox / 2, { align: "center" });
      }
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
      if (f.nome) doc.text(pulisci(f.nome), f.x, y + 6 + hBox + 4.5);
      if (f.img && f.img.firmato_il) doc.text("firmato il " + dataIt(f.img.firmato_il, true), f.x + wBox, y + 6 + hBox + 4.5, { align: "right" });
    });
  }

  function piePagina(doc, testo, quando) {
    var n = doc.getNumberOfPages();
    for (var p = 1; p <= n; p++) {
      doc.setPage(p);
      doc.setFont("helvetica", "normal"); doc.setFontSize(6.8); doc.setTextColor(70);
      doc.text("LEGENDA: C = CONFORME   NC = NON CONFORME   NA = NON APPLICABILE   NE = NON ESEGUITO   RNC = RISOLUZIONE NON CONFORMITA'", M, 297 - 9);
      doc.text(pulisci(testo) + " - generato il " + dataIt(quando, true) + " - documento protetto, non modificabile", M, 297 - 5.5);
      doc.text("Pagina " + p + " di " + n, 210 - M, 297 - 5.5, { align: "right" });
      doc.setTextColor(0);
    }
  }

  /**
   * Rapporto di intervento: dati = { azienda, visita, rapporto:{numero, firme, note, chiuso_il}, voci:[{intervento, lista}] }
   * restituisce un Blob application/pdf
   */
  function creaRapporto(dati) {
    var v = dati.visita, r = dati.rapporto, voci = dati.voci;
    var dataVerifica = (r.firme && r.firme.data_verifica) || r.chiuso_il || new Date().toISOString();
    var doc = nuovoDoc(r.numero, "Rapporto di intervento " + r.numero + " - " + v.cliente, "Rapporto di intervento " + r.numero, dati.azienda);

    // ---- pagina 1: riepilogo ----
    var y = 14;
    doc.setFont("helvetica", "bold"); doc.setFontSize(10.5);
    doc.text(pulisci(dati.azienda), M, y);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    doc.text("Rapporto n. " + r.numero, 210 - M, y, { align: "right" });
    y += 7;
    doc.setFont("helvetica", "bold"); doc.setFontSize(15);
    doc.text("RAPPORTO DI INTERVENTO", M, y);
    y += 5.5;
    doc.setFont("helvetica", "normal"); doc.setFontSize(10);
    doc.text("Riepilogo dei risultati delle check list eseguite (" + voci.length + ")", M, y);
    y = tabellaDati(doc, y + 3, v, dataVerifica, null, r.numero) + 4;

    var tot = { C: 0, NA: 0, NE: 0, NC: 0, RNC: 0 }, nc = [];
    var righe = voci.map(function (x, i) {
      var k = conta(x.intervento);
      Object.keys(tot).forEach(function (t) { tot[t] += k[t]; });
      x.intervento.risposte.forEach(function (ri, j) {
        if (ri.e === "NC") nc.push([String(i + 1), pulisci(x.lista.nome + (x.intervento.identificativo ? " - " + x.intervento.identificativo : "")),
          pulisci((j + 1) + ". " + x.lista.voci[j].split(" — ")[0]), pulisci(ri.nota || ""), ri.rnc ? "Risolta" : "Da risolvere"]);
      });
      var esito = k.NC ? (k.NC - k.RNC ? "NON CONFORME" : "CONFORME (NC risolte)") : "CONFORME";
      return [String(i + 1), pulisci(x.lista.nome), pulisci(x.intervento.identificativo || "-"), x.intervento.documento,
        String(k.C), String(k.NA), String(k.NE), String(k.NC) + (k.RNC ? " (" + k.RNC + " RNC)" : ""), esito];
    });
    doc.autoTable({ startY: y, margin: { left: M, right: M, bottom: 16 }, theme: "grid",
      head: [["N.", "CHECK LIST", "IMPIANTO / DISPOSITIVO", "DOC. N.", "C", "NA", "NE", "NC", "ESITO"]],
      body: righe,
      foot: [["", "TOTALE", "", "", String(tot.C), String(tot.NA), String(tot.NE), String(tot.NC) + (tot.RNC ? " (" + tot.RNC + " RNC)" : ""), ""]],
      styles: { font: "helvetica", fontSize: 8, cellPadding: 1.4, lineColor: 40, lineWidth: 0.2, textColor: 0, valign: "middle" },
      headStyles: { fillColor: [226, 226, 226], textColor: 0, fontSize: 7, fontStyle: "bold" },
      footStyles: { fillColor: [238, 238, 238], textColor: 0, fontStyle: "bold" },
      columnStyles: { 0: { cellWidth: 8, halign: "center" }, 3: { cellWidth: 24 }, 4: { cellWidth: 9, halign: "center" }, 5: { cellWidth: 9, halign: "center" },
        6: { cellWidth: 9, halign: "center" }, 7: { cellWidth: 16, halign: "center" }, 8: { cellWidth: 27, fontStyle: "bold" } },
      didParseCell: function (h) { if (h.section === "body" && h.column.index === 8 && /^NON/.test(h.cell.raw)) h.cell.styles.textColor = [179, 50, 31]; }
    });
    y = doc.lastAutoTable.finalY + 4;
    if (nc.length) {
      doc.autoTable({ startY: y, margin: { left: M, right: M, bottom: 16 }, theme: "grid",
        head: [["N.", "CHECK LIST", "VOCE", "NON CONFORMITA' RILEVATA", "STATO"]], body: nc,
        styles: { font: "helvetica", fontSize: 7.8, cellPadding: 1.4, lineColor: 40, lineWidth: 0.2, textColor: 0 },
        headStyles: { fillColor: [251, 233, 229], textColor: 0, fontSize: 7, fontStyle: "bold" },
        columnStyles: { 0: { cellWidth: 8, halign: "center" }, 1: { cellWidth: 40 }, 4: { cellWidth: 20 } } });
      y = doc.lastAutoTable.finalY + 4;
    }
    if (r.note && r.note.trim()) {
      doc.autoTable({ startY: y, margin: { left: M, right: M }, theme: "grid", head: [["NOTE GENERALI"]], body: [[pulisci(r.note.trim())]],
        styles: STILE, headStyles: { fillColor: [226, 226, 226], textColor: 0, fontSize: 7.5 } });
      y = doc.lastAutoTable.finalY + 4;
    }
    doc.setFontSize(8.5); doc.setFont("helvetica", "normal");
    doc.text(pulisci("Le check list compilate sono allegate di seguito (allegati 1-" + voci.length + ") e formano parte integrante di questo rapporto."), M, y + 2);
    blocchiFirma(doc, y + 8, v, r.firme || {}, dataVerifica);

    // ---- allegati: le check list ----
    voci.forEach(function (x, i) {
      doc.addPage();
      paginaChecklist(doc, dati.azienda, v, x.intervento, x.lista, dataVerifica, r.numero, i + 1);
    });
    piePagina(doc, "Rapporto " + r.numero, r.chiuso_il || new Date().toISOString());
    return doc.output("blob");
  }

  function nomeFileRapporto(dati) {
    var d = new Date((dati.rapporto.firme && dati.rapporto.firme.data_verifica) || dati.rapporto.chiuso_il || Date.now());
    var data = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    return (data + " Rapporto " + dati.rapporto.numero + " - " + dati.visita.cliente)
      .replace(/[\\\/:*?"<>|]/g, "-").replace(/[–—]/g, "-").replace(/\s+/g, " ").slice(0, 150) + ".pdf";
  }

  window.PdfChecklist = { creaRapporto: creaRapporto, nomeFileRapporto: nomeFileRapporto, data: dataIt };
})();
