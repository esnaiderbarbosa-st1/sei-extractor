function gerarDeclaracaoConformidade() {
      const preview = document.getElementById("declPreview");
      if (!preview || typeof BASE_AUDIT_DATA === "undefined" || !BASE_AUDIT_DATA) return;

      const escapeSeguro = v => {
        const s = String(v ?? "");
        if (typeof escHtmlHtml === "function") {
          return escHtmlHtml(s).replace(/'/g, "&#39;");
        }
        return s
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&#39;");
      };

      const ck = BASE_AUDIT_DATA.checklistCge || {};
      const achados = typeof getMergedFindings === "function" ? (getMergedFindings() || []) : [];
      const selecionados = achados.filter(f => {
        if (typeof getItemState !== "function") return true;
        return Boolean(getItemState(f.id)?.diligencia);
      });

      const extrairCodigos = textoCampo => {
        if (typeof textoCampo !== "string" || !textoCampo.trim()) return "";
        const rx = /\((\d{7,10})\)/g;
        const codigos = [];
        let m;
        while ((m = rx.exec(textoCampo)) !== null) {
          codigos.push(m[1]);
        }
        return [...new Set(codigos)].map(c => `(SEI ${c})`).join(", ");
      };

      const filtrarApenas = (textoCampo, padraoFonte) => {
        if (typeof textoCampo !== "string" || !textoCampo.trim()) return "";
        const rxFiltro = new RegExp(padraoFonte, "i");
        const partes = textoCampo.split(";").map(p => p.trim()).filter(Boolean);
        const filtradas = partes.filter(p => rxFiltro.test(p));
        return filtradas.join("; ");
      };

      const neLimpa = filtrarApenas(ck.empenho, "\\bempenho\\b") || "[Não identificado na extração — conferir NE no SEI]";
      const nfLimpa = filtrarApenas(ck.notaFiscal, "nota\\s*fiscal|\\bnf\\b|danfe|carta\\s*de\\s*corre") || "[Não identificada na extração — conferir NF no SEI]";

      const acharObsPorTermo = padraoFonte => {
        const rx = new RegExp(padraoFonte, "i");
        const m = selecionados.find(f => rx.test(`${f.titulo || ""} ${f.desc || ""} ${f.label || ""}`));
        return m ? (m.titulo || "") : "";
      };

      const itensChecklist = [
        { rotulo: "Contrato e Termos Aditivos Vigentes", val: ck.contrato, obs: acharObsPorTermo("contrato|substitui|marca") },
        { rotulo: "Publicação do Extrato do Contrato", val: ck.publicacao, obs: "" },
        { rotulo: "Portaria de Nomeação do Gestor e Fiscal do Contrato", val: ck.portaria, obs: "" },
        { rotulo: "Nota de Empenho", val: ck.empenho, obs: "" },
        { rotulo: "Ordem de Serviço / Entrega", val: ck.ordem, obs: "" },
        { rotulo: "Nota Fiscal da Empresa", val: ck.notaFiscal, obs: acharObsPorTermo("nota fiscal|carta de corre") },
        { rotulo: "Atesto de Nota Fiscal", val: ck.atesto, obs: acharObsPorTermo("atesto") },
        { rotulo: "Termo de Recebimento Provisório (TRP)", val: ck.trp, obs: acharObsPorTermo("provisório|trp") },
        { rotulo: "Termo de Recebimento Definitivo (TRD)", val: ck.trd, obs: acharObsPorTermo("definitivo|trd|prospecto") },
        { rotulo: "Relatório / Parecer de Fiscalização", val: ck.fiscalizacao, obs: acharObsPorTermo("parecer|dtic|fiscaliza") },
        { rotulo: "Certidões de Regularidade Fiscal, Trabalhista e FGTS", val: ck.certidoes, obs: acharObsPorTermo("certid|simples|sefaz|ocr") }
      ];

      const linhasTabelaHtml = itensChecklist.map(item => {
        const valorStr = typeof item.val === "string" ? item.val.trim() : "";
        const temDoc = valorStr.length > 0;

        // Evita cravar "Não" quando o documento apenas não foi localizado pela extração automática
        const colSim = temDoc ? "[ X ] Sim" : "[ &nbsp; ] Sim";
        const colNao = "[ &nbsp; ] Não";
        const colVerif = temDoc ? "[ &nbsp; ] Conferir" : "[ ? ] Conferir";

        const obsBase = temDoc
          ? escapeSeguro(valorStr)
          : "<em>Não localizado na extração automática (verificar no SEI/anexos)</em>";

        const obsFinal = item.obs
          ? `${obsBase}<br/><span style="color:#b91c1c;font-weight:bold;">ATENÇÃO: ${escapeSeguro(item.obs)}</span>`
          : obsBase;

        return `
          <tr>
            <td style="border:1px solid #000;padding:5px 8px;">${escapeSeguro(item.rotulo)}</td>
            <td style="border:1px solid #000;padding:5px 6px;text-align:center;white-space:nowrap;">${colSim}</td>
            <td style="border:1px solid #000;padding:5px 6px;text-align:center;white-space:nowrap;">${colNao}</td>
            <td style="border:1px solid #000;padding:5px 6px;text-align:center;white-space:nowrap;">${colVerif}</td>
            <td style="border:1px solid #000;padding:5px 8px;">${obsFinal}</td>
          </tr>
        `;
      }).join("");

      const textoOcorrencias = selecionados.length
        ? `Na pré-análise automática dos autos, foram apontados os seguintes itens para conferência, complementação ou saneamento pelo analista antes da conclusão: ${selecionados.map(f => `${f.titulo || "Item"} (${f.diligencia || f.desc || "conferir nos autos"})`).join("; ")}.`
        : "Não foram apontadas ocorrências ou ressalvas automáticas na pré-análise; conferir integralmente os autos no SEI antes de firmar a declaração definitiva.";

      const codEmpenho = extrairCodigos(ck.empenho) || "[CONFERIR SEI NE]";
      const codNf = extrairCodigos(ck.notaFiscal) || "[CONFERIR SEI NF]";
      const codOrdem = extrairCodigos(ck.ordem) || "[CONFERIR SEI OS/OE]";
      const valorSemPrefixo = String(BASE_AUDIT_DATA.valorRef || "[CONFERIR VALOR]").replace(/^R\$\s*/, "");

      const conclusaoTexto = selecionados.length
        ? `RASCUNHO DE PRÉ-ANÁLISE — Existem pendências/pontos de atenção assinalados no item 2 que exigem conferência, saneamento ou registro expresso de ressalva pelo Controle Interno antes de qualquer manifestação conclusiva quanto à conformidade da despesa (valor de referência: ${BASE_AUDIT_DATA.valorRef || "[CONFERIR VALOR]"}, interessada: ${BASE_AUDIT_DATA.contratada || "[CONFERIR EMPRESA]"}, CNPJ nº ${BASE_AUDIT_DATA.cnpjContratada || "[CONFERIR CNPJ]"}).`
        : `RASCUNHO DE PRÉ-ANÁLISE (SUJEITO À CONFERÊNCIA INTEGRAL DO ANALISTA) — Sem alertas automáticos pendentes na extração. Revisar e validar expressamente os documentos nos autos antes de declarar a conformidade da despesa referente a ${BASE_AUDIT_DATA.objetoResumo || "[CONFERIR OBJETO]"}, valor de referência de ${BASE_AUDIT_DATA.valorRef || "[CONFERIR VALOR]"}, em favor de ${BASE_AUDIT_DATA.contratada || "[CONFERIR EMPRESA]"}, CNPJ nº ${BASE_AUDIT_DATA.cnpjContratada || "[CONFERIR CNPJ]"}, nos termos da IN CGE nº 03/2026.`;

      const htmlDeclaracao = `
        <div style="font-family:'Times New Roman',Times,serif;font-size:12pt;color:#000;line-height:1.4;">
          <p style="font-weight:bold;font-size:13pt;margin:0 0 12px 0;">DECLARAÇÃO DE CONFORMIDADE Nº [XXX]/2026/PMAC - CI (RASCUNHO)</p>
          <p style="margin:0 0 12px 0;">
            <strong>Contrato:</strong> ${escapeSeguro(BASE_AUDIT_DATA.contrato || "[CONFERIR CONTRATO]")}<br/>
            <strong>Empresa Contratada:</strong> ${escapeSeguro(BASE_AUDIT_DATA.contratada || "[CONFERIR EMPRESA]")}, CNPJ Nº ${escapeSeguro(BASE_AUDIT_DATA.cnpjContratada || "[CONFERIR CNPJ]")}<br/>
            <strong>Período:</strong> [COMPLEMENTAR PERÍODO / REFERÊNCIA]
          </p>
          <p style="text-align:justify;margin:0 0 10px 0;">
            Trata-se de pré-análise documental da despesa decorrente do Contrato nº ${escapeSeguro(BASE_AUDIT_DATA.contrato || "[CONFERIR CONTRATO]")}, cujo objeto identificado na extração é ${escapeSeguro(BASE_AUDIT_DATA.objetoResumo || "[CONFERIR OBJETO]")}, para suporte à instrução na Polícia Militar do Estado do Acre (PMAC).
          </p>
          <p style="text-align:justify;margin:0 0 12px 0;">
            Minuta estruturada para apoio à conferência conforme o Anexo Único da Instrução Normativa nº 03/2026 da Controladoria-Geral do Estado do Acre, devendo ser revisada e ajustada diretamente no SEI antes da assinatura.
          </p>
          <p style="font-weight:bold;margin:12px 0 6px 0;">1. CHECKLIST DE VERIFICAÇÃO DOCUMENTAL (IN CGE 03/2026)</p>
          <table style="width:100%;border-collapse:collapse;border:1px solid #000;font-size:10.5pt;margin-bottom:14px;">
            <thead>
              <tr style="background:#e5e7eb;">
                <th style="border:1px solid #000;padding:6px 8px;text-align:left;width:28%;">Documento Requisitado</th>
                <th style="border:1px solid #000;padding:6px 6px;text-align:center;width:24%;" colspan="3">Situação na Extração / Conferência</th>
                <th style="border:1px solid #000;padding:6px 8px;text-align:left;width:48%;">Observação</th>
              </tr>
            </thead>
            <tbody>
              ${linhasTabelaHtml}
            </tbody>
          </table>
          <p style="font-weight:bold;margin:12px 0 6px 0;">2. OCORRÊNCIAS, RESSALVAS OU PROVIDÊNCIAS</p>
          <p style="text-align:justify;margin:0 0 12px 0;">${escapeSeguro(textoOcorrencias)}</p>
          <p style="font-weight:bold;margin:12px 0 6px 0;">3. DADOS DA NOTA FISCAL, CONTRIBUIÇÕES E EMPENHO</p>
          <p style="margin:0 0 6px 0;font-size:10.5pt;"><strong>NE extraída:</strong> ${escapeSeguro(neLimpa)} | <strong>NF extraída:</strong> ${escapeSeguro(nfLimpa)}</p>
          <table style="width:100%;border-collapse:collapse;border:1px solid #000;font-size:10pt;margin-bottom:14px;">
            <thead>
              <tr style="background:#e5e7eb;">
                <th style="border:1px solid #000;padding:5px 6px;text-align:center;">Vigência Contratual</th>
                <th style="border:1px solid #000;padding:5px 6px;text-align:center;">Objeto/Item</th>
                <th style="border:1px solid #000;padding:5px 6px;text-align:center;">OS Entrega/Serviço</th>
                <th style="border:1px solid #000;padding:5px 6px;text-align:center;">Nota Fiscal</th>
                <th style="border:1px solid #000;padding:5px 6px;text-align:center;">Valor R$</th>
                <th style="border:1px solid #000;padding:5px 6px;text-align:center;">Empenho</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="border:1px solid #000;padding:5px 6px;text-align:center;">[CONFERIR VIGÊNCIA]</td>
                <td style="border:1px solid #000;padding:5px 6px;text-align:center;">${escapeSeguro(BASE_AUDIT_DATA.objetoResumo || "[CONFERIR OBJETO]")}</td>
                <td style="border:1px solid #000;padding:5px 6px;text-align:center;">${escapeSeguro(codOrdem)}</td>
                <td style="border:1px solid #000;padding:5px 6px;text-align:center;">${escapeSeguro(codNf)}</td>
                <td style="border:1px solid #000;padding:5px 6px;text-align:right;">${escapeSeguro(valorSemPrefixo)}</td>
                <td style="border:1px solid #000;padding:5px 6px;text-align:center;">${escapeSeguro(codEmpenho)}</td>
              </tr>
            </tbody>
          </table>
          <p style="font-weight:bold;margin:14px 0 6px 0;">4. CONCLUSÃO</p>
          <p style="text-align:justify;margin:0 0 12px 0;">${escapeSeguro(conclusaoTexto)}</p>
        </div>
      `;

      preview.innerHTML = htmlDeclaracao;
      if (typeof ultimaDeclaracaoTexto !== "undefined") {
        ultimaDeclaracaoTexto = preview.innerText;
      }
    }
