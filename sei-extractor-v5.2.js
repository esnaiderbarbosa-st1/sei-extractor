function gerarDeclaracaoConformidade() {
      const ck = BASE_AUDIT_DATA.checklistCge || {};
      const selecionados = getMergedFindings().filter(f => getItemState(f.id).diligencia);

      const filtrarApenas = (textoCampo, rx) => {
        if (!textoCampo) return "";
        const partes = textoCampo.split(";").map(p => p.trim()).filter(Boolean);
        const filtradas = partes.filter(p => rx.test(p));
        return (filtradas.length ? filtradas : partes).join("; ");
      };

      const neLimpa = filtrarApenas(ck.empenho, /empenho/i) || "[INFORMAR NE]";
      const nfLimpa = filtrarApenas(ck.notaFiscal, /nota\s*fiscal|\bnf\b|danfe|carta\s*de\s*corre/i) || "[INFORMAR NF]";

      const acharObsPorTermo = rx => {
        const m = selecionados.find(f => rx.test(f.titulo + " " + f.desc + " " + f.label));
        return m ? m.titulo : "";
      };

      const itensChecklist = [
        { rotulo: "Contrato e Termos Aditivos Vigentes", val: ck.contrato, obs: acharObsPorTermo(/contrato|substitui|marca/i) },
        { rotulo: "Publica\u00e7\u00e3o do Extrato do Contrato", val: ck.publicacao, obs: "" },
        { rotulo: "Portaria de Nomea\u00e7\u00e3o do Gestor e Fiscal do Contrato", val: ck.portaria, obs: "" },
        { rotulo: "Nota de Empenho", val: ck.empenho, obs: "" },
        { rotulo: "Ordem de Servi\u00e7o / Entrega", val: ck.ordem, obs: "" },
        { rotulo: "Nota Fiscal da Empresa", val: ck.notaFiscal, obs: acharObsPorTermo(/nota fiscal|carta de corre/i) },
        { rotulo: "Atesto de Nota Fiscal", val: ck.atesto, obs: acharObsPorTermo(/atesto/i) },
        { rotulo: "Termo de Recebimento Provis\u00f3rio (TRP)", val: ck.trp, obs: acharObsPorTermo(/provis[o\u00f3]rio|trp/i) },
        { rotulo: "Termo de Recebimento Definitivo (TRD)", val: ck.trd, obs: acharObsPorTermo(/definitivo|trd|prospecto/i) },
        { rotulo: "Relat\u00f3rio / Parecer de Fiscaliza\u00e7\u00e3o", val: ck.fiscalizacao, obs: acharObsPorTermo(/parecer|dtic|fiscaliza/i) },
        { rotulo: "Certid\u00f5es de Regularidade Fiscal, Trabalhista e FGTS", val: ck.certidoes, obs: acharObsPorTermo(/certid|simples|sefaz|ocr/i) }
      ];

      const linhasTabelaHtml = itensChecklist.map(item => {
        const temDoc = Boolean(item.val && item.val.trim());
        const colSim = temDoc ? "[ X ] Sim" : "[ &nbsp; ] Sim";
        const colNao = temDoc ? "[ &nbsp; ] N\u00e3o" : "[ X ] N\u00e3o";
        const obsBase = temDoc
          ? escHtmlHtml(item.val)
          : "<em>N\u00e3o localizado automaticamente (verificar no SEI/anexos)</em>";
        const obsFinal = item.obs
          ? `${obsBase}<br/><span style="color:#b91c1c;font-weight:bold;">ATEN\u00c7\u00c3O: ${escHtmlHtml(item.obs)}</span>`
          : obsBase;
        return `
          <tr>
            <td style="border:1px solid #000;padding:5px 8px;">${escHtmlHtml(item.rotulo)}</td>
            <td style="border:1px solid #000;padding:5px 6px;text-align:center;white-space:nowrap;">${colSim}</td>
            <td style="border:1px solid #000;padding:5px 6px;text-align:center;white-space:nowrap;">${colNao}</td>
            <td style="border:1px solid #000;padding:5px 8px;">${obsFinal}</td>
          </tr>
        `;
      }).join("");

      const paragrafosAnaliseHtml = selecionados.length
        ? `
          <p style="text-align:justify;margin:0 0 8px 0;">
            Da an\u00e1lise da instru\u00e7\u00e3o processual, verificam-se os seguintes pontos de aten\u00e7\u00e3o que demandam confer\u00eancia, complementa\u00e7\u00e3o ou registro de ressalva antes da liquida\u00e7\u00e3o da despesa:
          </p>
          ${selecionados.map(f => `
            <p style="text-align:justify;margin:0 0 7px 0;">
              <strong>${escHtmlHtml(f.titulo)}.</strong> ${escHtmlHtml(f.desc)} <em>Provid\u00eancia:</em> ${escHtmlHtml(f.diligencia)}
            </p>
          `).join("")}
        `
        : `
          <p style="text-align:justify;margin:0 0 8px 0;">
            Os autos encontram-se regularmente instru\u00eddos com os documentos exigidos pela Instru\u00e7\u00e3o Normativa CGE n\u00ba 03/2026 e pela Lei Federal n\u00ba 14.133/2021, havendo compatibilidade entre o objeto contratado, o empenho, a nota fiscal atestada e os termos de recebimento.
          </p>
        `;

      const conclusaoTexto = selecionados.length
        ? "Diante do exposto, ap\u00f3s o saneamento/confer\u00eancia dos pontos apontados na an\u00e1lise (ou mediante registro expresso das ressalvas cab\u00edveis), manifesta-se quanto \u00e0 conformidade documental da despesa para fins de liquida\u00e7\u00e3o e pagamento, nos termos da Instru\u00e7\u00e3o Normativa CGE n\u00ba 03/2026 e da Portaria PMAC n\u00ba 01/2026."
        : "Diante do exposto, verifica-se que o presente processo administrativo encontra-se devidamente instru\u00eddo, raz\u00e3o pela qual esta Unidade Setorial de Controle Interno DECLARA A CONFORMIDADE documental da despesa para fins de liquida\u00e7\u00e3o e pagamento, nos termos da Instru\u00e7\u00e3o Normativa CGE n\u00ba 03/2026 e da Portaria PMAC n\u00ba 01/2026.";

      const htmlDeclaracao = `
        <div style="font-family:'Times New Roman',Times,serif;font-size:12pt;color:#000;line-height:1.4;">
          <p style="font-weight:bold;font-size:13pt;margin:0 0 12px 0;">DECLARA\u00c7\u00c3O DE CONFORMIDADE N\u00ba [XXX]/2026/PMAC - CI</p>
          <p style="margin:0 0 12px 0;">
            <strong>Contrato:</strong> ${escHtmlHtml(BASE_AUDIT_DATA.contrato)}<br/>
            <strong>Empresa Contratada:</strong> ${escHtmlHtml(BASE_AUDIT_DATA.contratada)}, CNPJ N\u00ba ${escHtmlHtml(BASE_AUDIT_DATA.cnpjContratada || "[INFORMAR CNPJ]")}<br/>
            <strong>Per\u00edodo / Refer\u00eancia:</strong> ${escHtmlHtml(BASE_AUDIT_DATA.objetoResumo)} [COMPLEMENTAR PER\u00cdODO / PARCELA]
          </p>
          <p style="text-align:justify;margin:0 0 10px 0;">
            Trata-se de pedido de an\u00e1lise acerca da execu\u00e7\u00e3o da despesa decorrente do Contrato n\u00ba ${escHtmlHtml(BASE_AUDIT_DATA.contrato)}, cujo objeto \u00e9 ${escHtmlHtml(BASE_AUDIT_DATA.objetoResumo)}, destinado ao atendimento das demandas da Pol\u00edcia Militar do Estado do Acre (PMAC).
          </p>
          <p style="text-align:justify;margin:0 0 12px 0;">
            Visando facilitar a confer\u00eancia e a visualiza\u00e7\u00e3o, a presente an\u00e1lise documental baseia-se no checklist estruturado abaixo. O modelo cumpre as diretrizes do Anexo \u00danico da Instru\u00e7\u00e3o Normativa n\u00ba 03/2026 da Controladoria-Geral do Estado do Acre, que disp\u00f5e sobre a formaliza\u00e7\u00e3o do Processo Administrativo de Despesa P\u00fablica (PADP).
          </p>
          <p style="font-weight:bold;margin:12px 0 6px 0;">1. CHECKLIST DE VERIFICA\u00c7\u00c3O DOCUMENTAL (IN CGE 03/2026)</p>
          <table style="width:100%;border-collapse:collapse;border:1px solid #000;font-size:10.5pt;margin-bottom:14px;">
            <thead>
              <tr style="background:#e5e7eb;">
                <th style="border:1px solid #000;padding:6px 8px;text-align:left;width:30%;">Documento Requisitado</th>
                <th style="border:1px solid #000;padding:6px 8px;text-align:center;width:22%;" colspan="2">Consta no Processo?</th>
                <th style="border:1px solid #000;padding:6px 8px;text-align:left;width:48%;">Observa\u00e7\u00e3o</th>
              </tr>
            </thead>
            <tbody>
              ${linhasTabelaHtml}
            </tbody>
          </table>
          <p style="font-weight:bold;margin:12px 0 6px 0;">2. DEMONSTRATIVO FINANCEIRO E OR\u00c7AMENT\u00c1RIO</p>
          <p style="margin:0 0 4px 0;"><strong>Nota de Empenho:</strong> ${escHtmlHtml(neLimpa)}</p>
          <p style="margin:0 0 4px 0;"><strong>Nota Fiscal:</strong> ${escHtmlHtml(nfLimpa)}</p>
          <p style="margin:0 0 4px 0;"><strong>Valor da Despesa / Refer\u00eancia:</strong> ${escHtmlHtml(BASE_AUDIT_DATA.valorRef)}</p>
          <p style="margin:0 0 10px 0;"><strong>Reten\u00e7\u00f5es Tribut\u00e1rias (IRRF / INSS / ISS / Simples Nacional):</strong> [CONFERIR NA NF, RETEN\u00c7\u00d5ES E CERTID\u00d5ES]</p>
          <p style="font-weight:bold;margin:14px 0 6px 0;">3. AN\u00c1LISE</p>
          ${paragrafosAnaliseHtml}
          <p style="font-weight:bold;margin:14px 0 6px 0;">4. CONCLUS\u00c3O</p>
          <p style="text-align:justify;margin:0 0 12px 0;">${escHtmlHtml(conclusaoTexto)}</p>
        </div>
      `;

      const preview = document.getElementById("declPreview");
      preview.innerHTML = htmlDeclaracao;
      ultimaDeclaracaoTexto = preview.innerText;
    }
