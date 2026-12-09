/* Genera il PDF definitivo di un intervento: stessa impostazione del modulo
   cartaceo, firme in fondo, documento protetto (solo stampa, niente modifiche).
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

  /**
   * dati = { azienda, visita, intervento, lista }
   * restituisce un Blob application/pdf
   */
  function creaPdf(dati) {
    var JsPDF = window.jspdf.jsPDF;
    var v = dati.visita, it = dati.intervento, l = dati.lista;
    var protezione = "pa-" + it.id.replace(/-/g, "").slice(0, 16) + "-" + Date.now().toString(36);
    var doc = new JsPDF({
      unit: "mm", format: "a4", compress: true,
      encryption: { userPassword: "", ownerPassword: protezione, userPermissions: ["print"] }
    });
    doc.setProperties({
      title: pulisci(l.nome + " - " + v.cliente),
      subject: "Check list di controllo " + it.documento,
      author: pulisci(dati.azienda),
      creator: "Check list manutenzione antincendio"
    });

    var M = 12, W = 210 - 2 * M, y = 14;
    var dataVerifica = it.firme.data_verifica || it.chiuso_il || new Date().toISOString();

    // ---- intestazione ----
    doc.setFont("helvetica", "bold"); doc.setFontSize(10.5);
    doc.text(pulisci(dati.azienda), M, y);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
    doc.text(pulisci(l.modulo + "  ·  Versione " + l.versione).replace("·", "-"), 210 - M, y, { align: "right" });
    y += 6;
    doc.setFont("helvetica", "bold"); doc.setFontSize(14);
    doc.text("CHECK LIST DI CONTROLLO", M, y);
    doc.setFontSize(9); doc.setFont("helvetica", "normal");
    doc.text("Documento n. " + it.documento, 210 - M, y, { align: "right" });
    y += 6;
    doc.setFont("helvetica", "bold"); doc.setFontSize(11.5);
    doc.text(pulisci(l.nome), M, y);
    if (l.norma) {
      doc.setFont("helvetica", "normal"); doc.setFontSize(9);
      doc.text(pulisci("Rif. norm.: " + l.norma), 210 - M, y, { align: "right" });
    }
    y += 3;

    var tecnici = v.tecnico + (v.altri ? ", " + v.altri : "");
    doc.autoTable({
      startY: y, margin: { left: M, right: M }, theme: "grid",
      styles: { font: "helvetica", fontSize: 9, cellPadding: 1.6, lineColor: 40, lineWidth: 0.2, textColor: 0 },
      columnStyles: { 0: { cellWidth: 34, fontStyle: "bold", fillColor: [238, 238, 238] }, 2: { cellWidth: 30, fontStyle: "bold", fillColor: [238, 238, 238] }, 3: { cellWidth: 34 } },
      body: [
        ["Cliente", pulisci(v.cliente), "Data verifica", dataIt(dataVerifica)],
        ["Sede / ubicazione", pulisci(v.ubicazione || "-"), "Impianto", pulisci(it.identificativo || "-")],
        (v.contratti && v.contratti.length
          ? ["Tecnici", pulisci(tecnici), "Contratto", pulisci(v.contratti.join(", "))]
          : ["Tecnici", { content: pulisci(tecnici), colSpan: 3 }])
      ]
    });
    y = doc.lastAutoTable.finalY + 4;

    // ---- voci ----
    var X = "X";
    var righe = l.voci.map(function (testo, i) {
      var r = it.risposte[i] || {};
      var parti = testo.split(" — ");
      return [
        String(i + 1),
        pulisci(parti[0]) + (parti[1] ? "\n" + pulisci(parti.slice(1).join(" - ")) : ""),
        r.e === "C" ? X : "", r.e === "NA" ? X : "", r.e === "NE" ? X : "", r.e === "NC" ? X : "",
        r.e === "NC" && r.rnc ? "RNC" : "",
        pulisci(r.nota || "")
      ];
    });
    doc.autoTable({
      startY: y, margin: { left: M, right: M, bottom: 16 }, theme: "grid",
      head: [["N.", "DESCRIZIONE ATTIVITA'", "CONF.", "NON\nAPPLIC.", "NON\nESEG.", "NON\nCONF.", "ESITO\nATTIV.", "NOTE"]],
      body: righe,
      styles: { font: "helvetica", fontSize: 8.2, cellPadding: 1.4, lineColor: 40, lineWidth: 0.2, textColor: 0, valign: "middle" },
      headStyles: { fillColor: [226, 226, 226], textColor: 0, fontSize: 6.2, halign: "center", fontStyle: "bold", cellPadding: 1 },
      columnStyles: {
        0: { cellWidth: 8, halign: "center" }, 1: { cellWidth: "auto" },
        2: { cellWidth: 12.5, halign: "center", fontStyle: "bold" }, 3: { cellWidth: 12.5, halign: "center", fontStyle: "bold" },
        4: { cellWidth: 12.5, halign: "center", fontStyle: "bold" }, 5: { cellWidth: 12.5, halign: "center", fontStyle: "bold" },
        6: { cellWidth: 13, halign: "center", fontStyle: "bold" }, 7: { cellWidth: 42, fontSize: 7.6 }
      },
      didParseCell: function (h) {
        if (h.section === "body" && it.risposte[h.row.index] && it.risposte[h.row.index].e === "NC") {
          h.cell.styles.fillColor = [251, 233, 229];
        }
      }
    });
    y = doc.lastAutoTable.finalY + 4;

    // ---- note generali ----
    if (it.noteGenerali && it.noteGenerali.trim()) {
      doc.autoTable({
        startY: y, margin: { left: M, right: M }, theme: "grid",
        head: [["NOTE GENERALI"]], body: [[pulisci(it.noteGenerali.trim())]],
        styles: { font: "helvetica", fontSize: 8.5, cellPadding: 1.8, lineColor: 40, lineWidth: 0.2, textColor: 0 },
        headStyles: { fillColor: [226, 226, 226], textColor: 0, fontSize: 7.5 }
      });
      y = doc.lastAutoTable.finalY + 4;
    }

    // ---- riepilogo esiti ----
    var k = { C: 0, NA: 0, NE: 0, NC: 0, RNC: 0 };
    it.risposte.forEach(function (r) { if (k[r.e] !== undefined) k[r.e]++; if (r.e === "NC" && r.rnc) k.RNC++; });
    doc.setFontSize(8.5);
    doc.text("Riepilogo: C " + k.C + "   NA " + k.NA + "   NE " + k.NE + "   NC " + k.NC +
      (k.RNC ? " (di cui risolte " + k.RNC + ")" : ""), M, y + 2);
    y += 6;

    // ---- firme, sempre insieme in fondo: se non ci stanno si va a pagina nuova ----
    var hBox = 42, hBlocco = hBox + 22;
    if (y + hBlocco > 297 - 16) { doc.addPage(); y = 18; }
    var wBox = (W - 8) / 2;
    var firme = [
      { titolo: "Firma del tecnico responsabile", nome: v.tecnico, img: it.firme.tecnico, x: M },
      { titolo: "Firma del cliente", nome: it.firme.cliente_assente ? "" : it.firme.firmatario, img: it.firme.cliente,
        assente: it.firme.cliente_assente, x: M + wBox + 8 }
    ];
    doc.setFontSize(9); doc.setFont("helvetica", "bold");
    doc.text("Data verifica: " + dataIt(dataVerifica), M, y);
    y += 3;
    firme.forEach(function (f) {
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

    // ---- legenda e piè di pagina ----
    var n = doc.getNumberOfPages();
    for (var p = 1; p <= n; p++) {
      doc.setPage(p);
      doc.setFont("helvetica", "normal"); doc.setFontSize(6.8); doc.setTextColor(70);
      doc.text("LEGENDA: C = CONFORME   NC = NON CONFORME   NA = NON APPLICABILE   NE = NON ESEGUITO   RNC = RISOLUZIONE NON CONFORMITA'",
        M, 297 - 9);
      doc.text("Documento " + it.documento + " - generato il " + dataIt(it.chiuso_il || new Date().toISOString(), true) +
        " - documento protetto, non modificabile", M, 297 - 5.5);
      doc.text("Pagina " + p + " di " + n, 210 - M, 297 - 5.5, { align: "right" });
      doc.setTextColor(0);
    }
    return doc.output("blob");
  }

  function nomeFile(dati) {
    var v = dati.visita, it = dati.intervento, l = dati.lista;
    var d = new Date(it.firme.data_verifica || it.chiuso_il || Date.now());
    var data = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    return (data + " " + l.nome + (it.identificativo ? " " + it.identificativo : "") + " - " + v.cliente)
      .replace(/[\\\/:*?"<>|]/g, "-").replace(/[\u2013\u2014]/g, "-").replace(/\s+/g, " ").slice(0, 150) + ".pdf";
  }

  window.PdfChecklist = { crea: creaPdf, nomeFile: nomeFile, data: dataIt };
})();
