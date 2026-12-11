const expandirArvore = async () => {
    const gatilhos = [...treeDoc.querySelectorAll("a, img, span, button, div")].filter(el => {
      const alt = (el.getAttribute?.("alt") || el.title || "").toLowerCase();
      const src = (el.getAttribute?.("src") || "").toLowerCase();
      const onclick = (el.getAttribute?.("onclick") || "").toLowerCase();
      const fechadoPorTexto = /abrir|expandir|mais|\+/.test(alt) || /plus|mais|fechad/.test(src);
      const fechadoPorFuncao = /arvore|pasta|no|abrir/.test(onclick) && !/visualizar/.test(onclick);
      return fechadoPorTexto || fechadoPorFuncao;
    });

    for (const g of gatilhos) {
      try {
        if (g.offsetParent !== null || g.tagName === "IMG" || g.tagName === "A") {
          g.click();
          await sleep(80);
        }
      } catch (_) {}
    }
    await sleep(300);
  };

  const getLinks = () => {
    const vistos = new Set();
    return [...treeDoc.querySelectorAll("a")].filter(a => {
      const href = a.getAttribute("href") || "";
      const title = clean(a.innerText || a.textContent || a.getAttribute("title") || "");
      if (!title || !href.includes("arvore_visualizar") || !/id_documento=/.test(href)) {
        return false;
      }
      const { idDocumento, idAnexo } = parseIds(href);
      const chave = `${idDocumento}__${idAnexo}`;
      if (vistos.has(chave)) return false;
      vistos.add(chave);
      return true;
    });
  };
