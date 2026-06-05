/* ═══════════════════════════════════════════════════════════════════
   PyEditor — editor Python 3 + console Pyodide embutido
   API pública:
     PyEditor.create(selector, options) → instância

   O painel de output hospeda o terminal jQuery diretamente (sem iframe).
   Pyodide é carregado via dynamic import de /pyodide/{mode}/pyodide.mjs,
   onde mode é 'full' | 'light', controlado pela opção create().
═══════════════════════════════════════════════════════════════════ */



/* ══════════════════════════════════════════════════════════════════
   Constantes
══════════════════════════════════════════════════════════════════ */
const _LH = 1.6;
const _FONTSIZE = 22;




/* ══════════════════════════════════════════════════════════════════
   Utilitários de carregamento (singleton por src)
══════════════════════════════════════════════════════════════════ */
const _scriptPromises = new Map();

function _loadScript(src) {
    if (_scriptPromises.has(src)) return _scriptPromises.get(src);
    const p = new Promise((resolve, reject) => {
        if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
        const s = document.createElement('script');
        s.src = src;
        s.onload = resolve;
        s.onerror = () => reject(new Error(`Falha ao carregar script: ${src}`));
        document.head.appendChild(s);
    });
    _scriptPromises.set(src, p);
    return p;
}


/* ══════════════════════════════════════════════════════════════════
   Singleton de Pyodide — partilhado entre todas as instâncias PyEditor
   do mesmo modo ('light' | 'full') numa mesma página.

   Cada instância recebe o mesmo objecto pyodide mas usa:
     • globals próprios  (pyodide.globals.get('dict')())
     • PyodideConsole própria (criada sobre esses globals)
   → execuções e variáveis são completamente isoladas por widget.

   Consumo de RAM: de N×180 MB para 1×180 MB por modo.
══════════════════════════════════════════════════════════════════ */
const _pyodideLoaders = {};   /* { 'light': Promise<pyodide>, 'full': Promise<pyodide> } */

function _getPyodide(mode) {
    if (_pyodideLoaders[mode]) return _pyodideLoaders[mode];
    _pyodideLoaders[mode] = (async () => {
        const indexURL = `/pyodide/${mode}/`;
        const { loadPyodide } = await import(indexURL + 'pyodide.mjs');
        return await loadPyodide({ indexURL });
    })();
    return _pyodideLoaders[mode];
}

/* ── CSS do tema do terminal (injetado uma vez no document) ─────── */
let _termCSSInjected = false;
function _injectTerminalCSS() {
    if (_termCSSInjected) return;
    _termCSSInjected = true;
    const st = document.createElement('style');
    st.id = 'py-terminal-theme';
    st.textContent = `
/* ── jQuery Terminal: oculta clipboard textarea e label visually-hidden
   Estes seletores precisam de contexto do container pois o CSS global do
   jquery.terminal.min.css não é carregado no pyeditor (só o JS é carregado). ── */
.py-terminal-container .cmd .cmd-clipboard {
    background: transparent !important;
    border: none !important;
    color: transparent !important;
    height: calc(16px / var(--pixel-density, 1)) !important;
    left: calc(-16px / var(--pixel-density, 1)) !important;
    outline: none !important;
    overflow: hidden !important;
    padding: 0 !important;
    position: absolute !important;
    resize: none !important;
    text-indent: -9999em !important;
    top: calc(var(--cursor-line, 0) * var(--size, 1) * (14px / var(--pixel-density, 1))) !important;
    white-space: pre !important;
    width: calc(16px / var(--pixel-density, 1)) !important;
    z-index: 1000 !important;
}
/* .visually-hidden é inserido pelo jquery.terminal directamente no body,
   fora do .py-terminal-container — o seletor não pode ter prefixo. */
.visually-hidden {
    clip: rect(0 0 0 0) !important;
    clip-path: inset(50%) !important;
    height: 1px !important;
    width: 1px !important;
    overflow: hidden !important;
    position: absolute !important;
    white-space: nowrap !important;
}

/* ── Contêiner do terminal embutido ── */
.py-terminal-container {
    width: 100%; height: 100%;
    overflow: hidden;
    background: #f1f0ff;
    display: flex; flex-direction: column;
}
.py-terminal-container .terminal {
    --background: #f1f0ff;
    --color: #000;
    --font: 'Oxygen Mono','JetBrains Mono','Fira Code',Consolas,monospace;
    --error-color: #c00;
    --link-color: #003893;
    flex: 1 1 auto;
    min-height: 0;
    height: 100%;
}
/* ── Scroll horizontal no console ──────────────────────────────────
   Estratégia correta para o jQuery Terminal:
   • .terminal-scroller  → é quem faz o scroll; precisa overflow-x:auto
   • .terminal e .terminal-output → precisam de width:max-content para
     empurrar o scroller e criar a área scrollável
   • Linhas já têm white-space:nowrap no jQuery Terminal — correto.
   NÃO usar overflow:visible nos filhos: isso impede o scroll de funcionar.
──────────────────────────────────────────────────────────────────── */

/* 1. Scroller: habilita overflow-x (o jQuery Terminal força hidden) */
.py-terminal-container .terminal-scroller {
    overflow-x: auto !important;
    overflow-y: auto !important;
    scrollbar-color: #888 #f1f0ff;
}

/* 2. .terminal: largura cresce com o conteúdo para empurrar o scroller */
.py-terminal-container .terminal {
    width: max-content !important;
    min-width: 100%;
}

/* 3. .terminal-output: idem */
.py-terminal-container .terminal-output {
    width: max-content !important;
    min-width: 100%;
}

/* 4. Linhas: não quebrar, largura automática pelo conteúdo */
.py-terminal-container .terminal-output > div,
.py-terminal-container .terminal-output > div > div {
    white-space: nowrap !important;
    width: max-content !important;
}

/* 5. .cmd (linha activa de input): mesma largura dinâmica */
.py-terminal-container .terminal .cmd {
    width: max-content !important;
    min-width: 100%;
}

/* Scrollbar visual */
.py-terminal-container .terminal-scroller::-webkit-scrollbar {
    background: #f1f0ff;
    width: 8px;
    height: 8px;
}
.py-terminal-container .terminal-scroller::-webkit-scrollbar-thumb {
    background: #888;
    border-radius: 4px;
}
.py-terminal-container .terminal-scroller::-webkit-scrollbar-track {
    background: transparent;
}
/* Background / color override para tema claro */
.py-terminal-container .cmd span[data-text]:not(.cmd-inverted):not(.token):not(.emoji),
.py-terminal-container .terminal,
.py-terminal-container .terminal-output > div:not(.raw) div > span:not(.token):not(.inverted):not(.terminal-inverted):not(.cmd-inverted):not(.terminal-error):not(.emoji) {
    background-color: #f1f0ff; color: #000;
}
@supports (--css: variables) {
    .py-terminal-container .cmd,
    .py-terminal-container .cmd div,
    .py-terminal-container .cmd span[data-text]:not(.cmd-inverted):not(.token):not(.emoji),
    .py-terminal-container .terminal,
    .py-terminal-container .terminal-output > :not(.raw) a,
    .py-terminal-container .terminal-output > :not(.raw) div,
    .py-terminal-container .terminal-output > :not(.raw) span[data-text]:not(.token):not(.inverted):not(.terminal-inverted):not(.cmd-inverted):not(.terminal-error):not(.emoji),
    .py-terminal-container .terminal.external [data-text] {
        background-color: var(--background,#f1f0ff);
        color: var(--color,#000);
    }
}
/* Cursor invertido */
.py-terminal-container .cmd.cmd.cmd .cmd-inverted,
.py-terminal-container .cmd.cmd.cmd .inverted,
.py-terminal-container .terminal .inverted,
.py-terminal-container .terminal .terminal-inverted {
    background-color: #000 !important; color: #f1f0ff !important;
}
.py-terminal-container .cmd .cmd-cursor.cmd-blink {
    background-color: #f1f0ff; color: #000;
}
/* ── Distinção visual input / output ─────────────────────────────────
   Cor do texto digitado pelo utilizador (linha activa + histórico):
   azul escuro #1a4fa0 — contrasta com o output preto #1a1e2e
   mas não conflita com o cursor invertido nem com erros vermelhos.

   Estrutura DOM do jquery.terminal:
     • .cmd                     → linha activa (prompt + texto em digitação)
     • .terminal-output > div   → linhas gravadas:
         – div que contém .cmd-prompt  → foi digitado pelo utilizador
         – div sem .cmd-prompt         → output do Python / banner
   ──────────────────────────────────────────────────────────────────── */
/* Linha activa: prompt ">>> " e texto sendo digitado agora */
.py-terminal-container .cmd .cmd-prompt span,
.py-terminal-container .cmd .cmd-wrapper span[data-text] span,
.py-terminal-container .cmd .cmd-wrapper span[data-text] {
    color: #1a4fa0 !important;
}
/* Histórico: linhas do terminal-output cujo div contém .cmd-prompt
   (são as linhas que o utilizador digitou e que ficam gravadas).
   Usamos :has() onde disponível; o fallback cobre o .cmd-prompt em si. */
.py-terminal-container .terminal-output div:has(> .cmd-prompt) span[data-text],
.py-terminal-container .terminal-output div:has(> .cmd-prompt) span[data-text] span,
.py-terminal-container .terminal-output .cmd-prompt span {
    color: #1a4fa0 !important;
}
/* Seleção */
.py-terminal-container .cmd span[data-text]:not(.far):not(.fa):not(.fas):not(.emoji) span::selection,
.py-terminal-container .terminal .terminal-output div div::selection,
.py-terminal-container .terminal .terminal-output span[data-text]:not(.emoji)::selection,
.py-terminal-container .terminal .terminal-output::selection {
    background-color: #003893 !important; color: #fff !important;
}
/* Loading placeholder */
.py-term-loading {
    display: flex; flex-direction: column;
    align-items: center; justify-content: center;
    height: 100%; gap: 14px;
    background: #f1f0ff;
    font-family: 'JetBrains Mono',Consolas,monospace;
    font-size: 12px; color: #6b7aaa;
}
.py-term-spinner {
    width: 30px; height: 30px;
    border: 3px solid rgba(0,56,147,.18);
    border-radius: 50%;
    border-top-color: #003893;
    animation: py-spin 0.9s ease-in-out infinite;
}
@keyframes py-spin { to { transform: rotate(360deg); } }
`;
    document.head.appendChild(st);
}

/* ══════════════════════════════════════════════════════════════════
   Syntax highlight Python
══════════════════════════════════════════════════════════════════ */
const _PY_KW = new Set([
    'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await',
    'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except',
    'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is',
    'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return',
    'try', 'while', 'with', 'yield'
]);
const _PY_BUILTIN = new Set([
    'print', 'input', 'len', 'range', 'int', 'float', 'str', 'bool',
    'list', 'dict', 'set', 'tuple', 'type', 'isinstance', 'issubclass',
    'hasattr', 'getattr', 'setattr', 'delattr', 'callable', 'iter',
    'next', 'enumerate', 'zip', 'map', 'filter', 'sorted', 'reversed',
    'min', 'max', 'sum', 'abs', 'round', 'open', 'super', 'object',
    'Exception', 'ValueError', 'TypeError', 'KeyError', 'IndexError',
    'AttributeError', 'NotImplementedError', 'StopIteration',
    '__init__', '__str__', '__repr__', '__len__', '__name__',
]);

function _pyEsc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function _highlightPy(code) {
    const re = /([fFbBrRuU]{0,2}"""[\s\S]*?"""|[fFbBrRuU]{0,2}'''[\s\S]*?'''|[fFbBrRuU]?"(?:[^"\\]|\\.)*"|[fFbBrRuU]?'(?:[^'\\]|\\.)*')|(#[^\n]*)|(0[xX][0-9a-fA-F]+|\d+(?:\.\d*)?(?:[eE][+-]?\d+)?[jJ]?)|([a-zA-Z_]\w*)|([+\-*\/%=!<>&|^~?:;,.(){}\[\]])/gm;
    let out = '', last = 0;
    code.replace(re, (m, str, cmt, num, id, op, off) => {
        if (off > last) out += _pyEsc(code.slice(last, off));
        last = off + m.length;
        if (str !== undefined) out += `<span class="tk-str">${_pyEsc(m)}</span>`;
        else if (cmt !== undefined) out += `<span class="tk-cmt">${_pyEsc(m)}</span>`;
        else if (num !== undefined) out += `<span class="tk-num">${_pyEsc(m)}</span>`;
        else if (id !== undefined) {
            if (_PY_KW.has(m)) out += `<span class="tk-kw">${_pyEsc(m)}</span>`;
            else if (_PY_BUILTIN.has(m)) out += `<span class="tk-fn">${_pyEsc(m)}</span>`;
            else out += _pyEsc(m);
        }
        else if (op !== undefined) out += `<span class="tk-op">${_pyEsc(m)}</span>`;
        return m;
    });
    if (last < code.length) out += _pyEsc(code.slice(last));
    out = out.replace(
        /(<span class="tk-kw">def<\/span>)([ \t]+)([a-zA-Z_]\w*)/g,
        (_, kw, sp, nm) => `${kw}${_pyEsc(sp)}<span class="tk-fn">${_pyEsc(nm)}</span>`
    );
    return out;
}


/* ══════════════════════════════════════════════════════════════════
   Fragmentos — parse de "1-2|4-8|10" → array de Set<number>
   Cada segmento separado por | é um fragmento; dentro de cada
   segmento vírgulas separam intervalos/números individuais.
   Um segmento vazio (||) gera null → todas as linhas visíveis.
══════════════════════════════════════════════════════════════════ */
function _parseLineNumbers(attr) {
    if (!attr || !attr.trim()) return [];
    return attr.split('|').map(seg => {
        seg = seg.trim();
        if (seg === '') return null;
        const set = new Set();
        seg.split(',').forEach(part => {
            part = part.trim();
            const range = part.match(/^(\d+)-(\d+)$/);
            if (range) {
                const lo = parseInt(range[1]), hi = parseInt(range[2]);
                for (let i = lo; i <= hi; i++) set.add(i);
            } else if (/^\d+$/.test(part)) {
                set.add(parseInt(part));
            }
        });
        return set.size ? set : null;
    });
}

/* Divide HTML já com tokens de sintaxe em uma string por linha,
   fechando e reabrindo spans ativos a cada quebra de linha para que
   cada hl-line contenha HTML bem-formado. Necessário para strings e
   comentários multiline ('''...''') que geram spans com \n interno. */
function _splitHtmlByNewlines(html, expectedLines) {
    const result = [];
    let current = '', inTag = false;
    const openSpans = [];   // pilha das tags de abertura ainda abertas
    let tagBuf = '';

    for (let i = 0; i < html.length; i++) {
        const ch = html[i];
        if (ch === '<') {
            inTag = true;
            tagBuf = '<';
        } else if (ch === '>' && inTag) {
            inTag = false;
            tagBuf += '>';
            current += tagBuf;
            if (tagBuf.startsWith('</')) {
                openSpans.pop();                    // tag de fechamento
            } else if (!tagBuf.endsWith('/>')) {
                openSpans.push(tagBuf);             // tag de abertura
            }
            tagBuf = '';
        } else if (inTag) {
            tagBuf += ch;
        } else if (ch === '\n') {
            // fecha spans abertos antes da quebra de linha
            for (let k = openSpans.length - 1; k >= 0; k--) current += '</span>';
            result.push(current);
            current = '';
            // reabre os mesmos spans na linha seguinte
            for (let k = 0; k < openSpans.length; k++) current += openSpans[k];
        } else {
            current += ch;
        }
    }
    // fecha eventuais spans abertos na última linha
    for (let k = openSpans.length - 1; k >= 0; k--) current += '</span>';
    result.push(current);

    while (result.length < expectedLines) result.push('');
    return result.slice(0, expectedLines);
}

/* ══════════════════════════════════════════════════════════════════
   Highlight de colunas — parse de "2[1-8],2[10-18][cyan],7[5-30]"
   Formato: linha[colInicio-colFim] ou linha[colInicio-colFim][cor]
   Cor padrão: yellow
══════════════════════════════════════════════════════════════════ */
function _parseHighlightAttr(attr) {
    const map = new Map();
    if (!attr || !attr.trim()) return map;
    const tokenRe = /(\d+)\[(\d+)-(\d+)\](?:\[([^\]]+)\])?/g;
    let m;
    while ((m = tokenRe.exec(attr)) !== null) {
        const lineNum = parseInt(m[1]);
        const colStart = parseInt(m[2]);
        const colEnd = parseInt(m[3]);
        const color = m[4] ? m[4].trim() : 'yellow';
        if (!map.has(lineNum)) map.set(lineNum, []);
        map.get(lineNum).push({ start: colStart, end: colEnd, color });
    }
    return map;
}

function _buildLineMarkBackground(marks) {
    if (!marks || marks.length === 0) return '';
    const sorted = [...marks].sort((a, b) => a.start - b.start);
    const stops = [];
    let cursor = 0;
    sorted.forEach(({ start, end, color }) => {
        const s = start - 1, e = end;
        if (s > cursor) stops.push(`transparent ${cursor}ch`, `transparent ${s}ch`);
        stops.push(`${color} ${s}ch`, `${color} ${e}ch`);
        cursor = e;
    });
    stops.push(`transparent ${cursor}ch`);
    return `linear-gradient(90deg, ${stops.join(', ')})`;
}

/* ── Contador de instâncias ─────────────────────────────────────── */
let _pyCount = 0;

/* ══════════════════════════════════════════════════════════════════
   PyEditorInstance
══════════════════════════════════════════════════════════════════ */
class PyEditorInstance {

    constructor(container, opts) {
        this._id = ++_pyCount;
        this._container = container;
        this._opts = opts;
 
        /* opts.code pode chegar com entidades HTML escapadas se lido via innerHTML.
           Lê sempre o <template> do container via .content.textContent (texto cru,
           sem escape). Só usa opts.code como fallback se não houver <template>. */
        const _tmpl = container.querySelector('template');
        if (_tmpl) {
            this._defaultCode = _tmpl.content.textContent.replace(/^\n/, '').replace(/\n$/, '');
        } else {
            /* Decodifica entidades caso opts.code tenha vindo de innerHTML */
            const _ta = document.createElement('textarea');
            _ta.innerHTML = opts.code || '';
            this._defaultCode = _ta.value;
        }
 
        this._activeLine = 1;
        this._currentFz = opts.fontSize || _FONTSIZE;
        this._currentTfz = opts.terminalFontSize || _FONTSIZE;
        this._FZ_MIN = 5; this._FZ_MAX = 136;
        this._cachedChW = 0;
        this._userResized = false; /* true após drag manual → bloqueia ajuste automático */
        this._lockContainerHeight = null;

        this._fragState = { fragments: [], current: -1 };
 
        /* Modo Pyodide: opção create() → query string → default 'full' */
        let mode = opts.mode || 'light';
        const qp = new URLSearchParams(window.location.search);
        if (qp.has('mode') && ['full', 'light'].includes(qp.get('mode')))
            mode = qp.get('mode');
        this._currentMode = mode;
 
        /* Estado do terminal */
        this._consoleReady = false;
        this._term = null;   /* instância jquery.terminal */
        this._interpreter = null;   /* função interpreter do Pyodide */
 

 
        _injectTerminalCSS();
        this._build();          /* ← DOM criado aqui */
        this._applyFontSizes();

        this._init();
        this._bindAll();
    }



    /* ── ID único por instância ───────────────────────────────── */
    _uid(n) { return `pe${this._id}-${n}`; }

    /* ── Monta o DOM do widget ────────────────────────────────── */
    _build() {
        const id = n => this._uid(n);
        const opts = this._opts;
        const fname = opts.filename || 'main.py';

        const pos = String(opts.terminalPosition || 'right')
            .trim()
            .toLowerCase();

        const isVert = pos === 'top' || pos === 'bottom';

        // const pos = opts.terminalPosition || 'right';
        // const isVert = pos === 'top' || pos === 'bottom';

        let wDir = 'row';
        if (pos === 'top') wDir = 'column-reverse';
        if (pos === 'bottom') wDir = 'column';
        if (pos === 'left') wDir = 'row-reverse';

        // const sA = `spellcheck="${opts.spellcheck      !== undefined ? opts.spellcheck      : false}"`;
        const spellVal = String(opts.spellcheck) === 'true' ? 'true' : 'false';
        const sA = `spellcheck="${spellVal}"`;

        const aC = `autocomplete="${opts.autocomplete !== undefined ? opts.autocomplete : 'off'}"`;
        const aR = `autocorrect="${opts.autocorrect !== undefined ? opts.autocorrect : 'off'}"`;
        const aP = `autocapitalize="${opts.autocapitalize !== undefined ? opts.autocapitalize : 'off'}"`;
        const lnA = opts.linenumbers ? ` data-line-numbers="${_pyEsc(opts.linenumbers)}"` : '';
        const hlA = opts.highlight ? ` data-highlight="${_pyEsc(opts.highlight)}"` : '';

        const mode = this._currentMode;

        this._container.innerHTML = `
<div class="ct-widget" id="${id('root')}"
     style="display:flex;flex-direction:column;height:100%;width:100%;overflow:hidden;position:relative;">

  <!-- Toolbar -->
  <div class="ct-toolbar" id="${id('toolbar')}">
    <div class="ct-toolbar-title">
      <i class="nf nf-md-language_python" style="font-size:18px;color:#ffe066;"></i>
      <span class="ct-filename">${_pyEsc(fname)}</span>
      <span class="ct-lang-badge py">Python 3</span>
    </div>
    <div class="ct-tb-sep"></div>
    <button class="ct-tb-btn ct-primary" id="${id('btnRun')}" title="Executar (Ctrl+Enter)">
      <i class="nf nf-fa-play ct-tb-btn-icon"></i><span>Executar</span>
    </button>
    <div class="ct-tb-sep"></div>
    <button class="ct-tb-btn" id="${id('btnReset')}" title="Restaurar código inicial">
      <i class="nf nf-md-restore ct-tb-btn-icon"></i><span>Restaurar</span>
    </button>
    <div style="flex:1"></div>
    <span class="py-mode-badge${mode === 'light' ? ' light' : ''}" id="${id('mode-badge')}"
          title="Alternar versão Pyodide (full / light)">${mode}</span>
    <div class="ct-tb-sep"></div>
    <button class="ct-tb-btn" id="${id('btnCopy')}" title="Copiar código">
      <i class="nf nf-md-content_copy ct-tb-btn-icon"></i><span>Copiar</span>
    </button>
    <div class="ct-tb-sep"></div>
    <button class="ct-tb-btn" id="${id('btnShortcuts')}" title="Atalhos de teclado">
      <i class="nf nf-md-keyboard ct-tb-btn-icon"></i>
    </button>
  </div>

  <!-- Modal de atalhos -->
  <div class="ct-shortcuts-overlay" id="${id('shortcuts-overlay')}" style="display:none;">
    <div class="ct-shortcuts-modal">
      <div class="ct-shortcuts-header">
        <span>Atalhos de teclado</span>
        <button class="ct-shortcuts-close" id="${id('shortcuts-close')}">✕</button>
      </div>
      <div class="ct-shortcuts-body">
        <table class="ct-shortcuts-table">
          <tr><td><kbd>Ctrl</kbd>+<kbd>Enter</kbd></td><td>Executar código</td></tr>
          <tr><td><kbd>Ctrl</kbd>+<kbd>/</kbd></td><td>Comentar / descomentar linha(s)</td></tr>
          <tr><td><kbd>Ctrl</kbd>+<kbd>D</kbd></td><td>Duplicar linha</td></tr>
          <tr><td><kbd>Alt</kbd>+<kbd>↑</kbd> / <kbd>↓</kbd></td><td>Mover linha</td></tr>
          <tr><td><kbd>Tab</kbd></td><td>Indentar</td></tr>
          <tr><td><kbd>Shift</kbd>+<kbd>Tab</kbd></td><td>Desindentar</td></tr>
          <tr><td><kbd>Home</kbd></td><td>Início da linha (ignora espaços)</td></tr>
        </table>
        <p class="ct-shortcuts-note">Em Mac, use <kbd>Cmd</kbd> no lugar de <kbd>Ctrl</kbd>.</p>
      </div>
    </div>
  </div>

  <!-- Workspace -->
  <div class="ct-workspace" id="${id('workspace')}" style="flex-direction:${wDir};">

    <!-- Editor pane -->
    <div class="ct-editor-pane" id="${id('editor-pane')}">
      <div class="ct-editor-pane-header">
        <div class="ct-drag-handle" id="${id('editor-drag-h')}" title="Arrastar painel">⠿</div>
        <div class="ct-dot" id="${id('edit-dot')}"></div>
        <span class="ct-editor-filename">${_pyEsc(fname)}</span>
        <div class="ct-editor-center">
          <div class="ct-frag-bar" id="${id('frag-bar')}" style="display:none">
            <button id="${id('frag-prev')}" title="Fragmento anterior">‹</button>
            <span id="${id('frag-label')}">1 / 1</span>
            <button id="${id('frag-next')}" title="Próximo fragmento">›</button>
          </div>
          <div class="ct-tb-fz" title="Fonte do editor">
            <button id="${id('fz-dn')}">−</button>
            <span   id="${id('fz-val')}">${this._currentFz}</span>
            <button id="${id('fz-up')}">+</button>
          </div>
        </div>
        <span class="ct-cursor-info" id="${id('cursor-info')}" style="margin-left:auto">Ln 1, Col 1</span>
      </div>
      <div class="ct-editor-scroll" id="${id('editor-scroll')}">
        <div class="ct-code-area" id="${id('code-area')}">
          <div class="ct-gutter" id="${id('gutter')}"></div>
          <div class="ct-code-inner" id="${id('code-inner')}">
            <div class="ct-highlight-layer" id="${id('hl-layer')}" aria-hidden="true"></div>
            <textarea id="${id('code-input')}" class="ct-code-input"
            ${sA} ${aC} ${aR} ${aP}
            lang="en" data-gramm="false" data-gramm_editor="false" data-enable-grammarly="false"
            aria-label="Editor Python"
            ${lnA} ${hlA}></textarea>
          </div>
        </div>
      </div>
    </div>

    <!-- Resizer -->
    <div class="ct-resizer" id="${id('resizer')}"
         style="cursor:${isVert ? 'row-resize' : 'col-resize'};"></div>

    <!-- Output pane -->
    <div class="ct-output-pane" id="${id('output-pane')}">
      <div class="ct-output-pane-header">
        <div class="ct-drag-handle" id="${id('output-drag-h')}" title="Arrastar painel">⠿</div>
        <div class="ct-output-left">
          <i class="nf nf-md-language_python ct-icon-term" style="color:#ffe066;"></i>
          <span style="font-weight:600;font-size:12px;color:var(--text-main);">Console Python</span>
          <span id="${id('out-status')}" style="font-size:11px;color:var(--text-muted);margin-left:4px;"></span>
        </div>
        <div class="ct-output-center">
          <div class="ct-out-fz" title="Fonte do terminal">
            <button id="${id('tfz-dn')}">−</button>
            <span   id="${id('tfz-val')}">${this._currentTfz}</span>
            <button id="${id('tfz-up')}">+</button>
          </div>
        </div>
        <div class="ct-output-right">
          <button class="ct-out-btn" id="${id('btnReload')}" title="Limpar terminal e reiniciar ambiente Python">
            <i class="nf nf-md-broom"></i><span>Limpar</span>
          </button>
        </div>
      </div>
      <!-- Terminal embutido (sem iframe) -->
      <div class="ct-output-scroll" id="${id('output-scroll')}" style="padding:0;overflow:hidden;">
        <div class="py-terminal-container" id="${id('term-container')}">
          <div class="py-term-loading" id="${id('term-loading')}">
            <div class="py-term-spinner"></div>
            <span>Carregando Pyodide [${mode}]…</span>
          </div>
        </div>
      </div>
    </div>

  </div><!-- /.ct-workspace -->

  <!-- Snap overlay -->
  <div class="ct-snap-overlay" id="${id('snap-overlay')}"
       style="display:none;position:absolute;inset:0;pointer-events:none;">
    <div class="ct-snap-zone" data-zone="left">  <span class="ct-snap-zone-label">⬅ Esquerda</span></div>
    <div class="ct-snap-zone" data-zone="right"> <span class="ct-snap-zone-label">Direita ➡</span></div>
    <div class="ct-snap-zone" data-zone="top">   <span class="ct-snap-zone-label">⬆ Cima</span></div>
    <div class="ct-snap-zone" data-zone="bottom"><span class="ct-snap-zone-label">⬇ Baixo</span></div>
  </div>

  <!-- Status bar -->
  <div class="ct-statusbar">
    <div class="ct-sb-item">
      <i class="nf nf-md-language_python" style="font-size:13px;color:#ffe066;"></i>
      <!-- <span>Python 3 / Pyodide</span> -->
      <span id="${id('sb-python')}">Python 3 / Pyodide</span>
    </div>
    <div class="ct-sb-sep"></div>
    <div class="ct-sb-item">
      <i class="nf nf-md-format_list_numbered" style="font-size:12px;"></i>
      <span id="${id('sb-lines')}">1 linha</span>
    </div>
    <div class="ct-sb-sep"></div>
    <div class="ct-sb-item">UTF-8</div>
    <div class="ct-sb-sep"></div>
    <div class="ct-sb-item" id="${id('sb-mode')}">
      <i class="nf nf-fa-microchip" style="font-size:12px;"></i>
      <span>${mode}</span>
    </div>
    <span id="${id('status-msg')}" style="margin-left:auto;">Carregando Pyodide…</span>
  </div>
</div>`;

        /* ── Refs ─────────────────────────────────────────────── */
        const q = n => document.getElementById(this._uid(n));
        this._el = {
            root: q('root'),
            workspace: q('workspace'),
            codeInput: q('code-input'),
            hlLayer: q('hl-layer'),
            gutter: q('gutter'),
            editorScroll: q('editor-scroll'),
            codeArea: q('code-area'),
            codeInner: q('code-inner'),
            editDot: q('edit-dot'),
            cursorInfo: q('cursor-info'),
            sbLines: q('sb-lines'),
            sbMode: q('sb-mode'),
            statusMsg: q('status-msg'),
            fzVal: q('fz-val'),
            tfzVal: q('tfz-val'),
            btnRun: q('btnRun'),
            btnReset: q('btnReset'),
            btnCopy: q('btnCopy'),
            btnReload: q('btnReload'),
            btnShortcuts: q('btnShortcuts'),
            shortcutsOverlay: q('shortcuts-overlay'),
            shortcutsClose: q('shortcuts-close'),
            modeBadge: q('mode-badge'),
            outStatus: q('out-status'),
            fragBar: q('frag-bar'),
            fragLabel: q('frag-label'),
            fragPrev: q('frag-prev'),
            fragNext: q('frag-next'),
            editorPane: q('editor-pane'),
            resizer: q('resizer'),
            outputPane: q('output-pane'),
            outputScroll: q('output-scroll'),
            termContainer: q('term-container'),
            termLoading: q('term-loading'),
            snapOverlay: q('snap-overlay'),
            editorDragH: q('editor-drag-h'),
            outputDragH: q('output-drag-h'),
        };
    }

    /* ── CSS vars ─────────────────────────────────────────────── */
    _applyFontSizes() {
        const r = this._el.root;
        r.style.setProperty('--editor-fs', this._currentFz + 'px');
        r.style.setProperty('--terminal-fs', this._currentTfz + 'px');
        r.style.setProperty('--line-h', `${_LH}`);
        r.style.setProperty('--gutter-w', '52px');
        r.style.setProperty('--font-editor', "'JetBrains Mono','Fira Code','Cascadia Code',Consolas,monospace");
    }

    /* ── Syntax highlight + gutter ───────────────────────────── */
    _updateHighlight() {
        const el = this._el;
        const code = el.codeInput.value;
        const lines = code.split('\n');
        const n = lines.length;

        /* ── hlLayer: uma <span class="hl-line"> por linha ── */
        const fullHtml = _highlightPy(code);
        const lineHtmls = _splitHtmlByNewlines(fullHtml, n);
        const hlAttr = el.codeInput.getAttribute('data-highlight') || '';
        const hlMarks = _parseHighlightAttr(hlAttr);
        el.hlLayer.innerHTML = lineHtmls.map((h, i) => {
            const lineNum = i + 1;
            const marks = hlMarks.get(lineNum);
            const bgStyle = marks ? ` style="background-image:${_buildLineMarkBackground(marks)}"` : '';
            const trail = (i < n - 1) ? '\n' : '';
            return `<span class="hl-line" data-ln="${lineNum}"${bgStyle}>${h}${trail}</span>`;
        }).join('');

        /* ── Gutter ── */
        /* O gutter tem overflow-y:hidden e height=visH (janela visível).
         * A sincronização é feita via gutter.scrollTop = editorScroll.scrollTop.
         *
         * PROBLEMA: para que gutter.scrollTop = T funcione, o conteúdo do gutter
         * deve ser >= visH + T. O T máximo é (n×lh + 24 − visH), logo o conteúdo
         * mínimo necessário é n×lh + 24.
         * Calculamos nTotal MATEMATICAMENTE (sem ler scrollHeight do DOM, que pode
         * estar desatualizado no mesmo frame em que innerHTML acabou de mudar).
         *
         * nExtra: spans vazios extras para cobrir padding (24px) + visH completo,
         * garantindo que o gutter pode sempre ser scrollado até o fim do código. */
        const fsStr = el.root.style.getPropertyValue('--editor-fs') || `${_FONTSIZE}px`;
        const lhStr = el.root.style.getPropertyValue('--line-h') || `${_LH}`;
        const lh = parseFloat(fsStr) * parseFloat(lhStr);
        const visH = el.editorScroll.clientHeight || 200;

        /* Lê N declarado pelo autor:
           1º — data-editor-lines="N" no container .pyeditor
           2º — extrai N de style="height:calc(var(--pe-fixed-h) + var(--pe-line-h)*N)"
           n <= N : widget com altura fixa, sem scroll necessário.
           n >  N : conteúdo maior — scroll ativo. */
        let _declaredN = NaN;
        const _pyeditorEl = this._container;
        if (_pyeditorEl.dataset.editorLines) {
            _declaredN = parseInt(_pyeditorEl.dataset.editorLines, 10);
        } else {
            const _styleN = (_pyeditorEl.style.height || '').match(
                /var\(--pe-line-h\)\s*\*\s*(\d+(?:\.\d+)?)/
            );
            if (_styleN) _declaredN = parseFloat(_styleN[1]);
        }
        this._declaredN = _declaredN;
        this._lhPx = lh;
        this._nLines = n;
        const _hasN = !isNaN(_declaredN);
        const _overN = _hasN && n > _declaredN;  /* código excede N */
        /* overflow do editorScroll:
           - sem N ou n > N : auto (scroll normal)
           - n <= N         : hidden (widget clipa na borda, sem espaço em branco) */
        el.editorScroll.style.overflowY = _overN ? 'auto' : (_hasN ? 'hidden' : '');
        let nExtra;
        if (_hasN) {
            nExtra = Math.max(0, _declaredN - n);
        } else {
            nExtra = Math.ceil((visH + 24) / lh) + 1;
        }
        const nTotal = n + nExtra;
        const existing = el.gutter.children;
        while (existing.length < nTotal) {
            const s = document.createElement('span');
            s.className = 'gutter-line';
            el.gutter.appendChild(s);
        }
        while (existing.length > nTotal) el.gutter.removeChild(el.gutter.lastChild);
        for (let i = 0; i < nTotal; i++) {
            if (i < n) {
                existing[i].textContent = i + 1;
                existing[i].classList.toggle('active', i + 1 === this._activeLine);
            } else {
                existing[i].textContent = '';
                existing[i].classList.remove('active');
            }
            existing[i].style.height = lh + 'px';
        }

        el.sbLines.textContent = n + (n === 1 ? ' linha' : ' linhas');
        this._syncEditorHeight();

        /* Aplica fragmento activo (dim/show) */
        if (this._fragState.current >= 0) this._applyFragment();

        /* Ajusta posição do resizer ao conteúdo (só quando sepbar não foi fixado) */
        if (this._opts.sepbar === undefined) {

            const pos = String(this._opts.terminalPosition ?? "right")
                .trim()
                .toLowerCase();

            if (!["top","bottom"].includes(pos)) {
                this._fitEditorToContent();
            }

            // const pos = this._opts.terminalPosition || 'right';
            // if (pos !== 'top' && pos !== 'bottom') this._fitEditorToContent();

        }
    }

    /* ── Fragment helpers ───────────────────────────────────── */
    _initFragments() {
        const attr = this._el.codeInput.getAttribute('data-line-numbers') || '';
        this._fragState.fragments = _parseLineNumbers(attr);
        this._fragState.current = this._fragState.fragments.length ? 0 : -1;
    }

    _applyFragment() {
        const lines = this._el.hlLayer.querySelectorAll('.hl-line');
        const gutterLines = this._el.gutter.querySelectorAll('.gutter-line');
        const frag = this._fragState.fragments[this._fragState.current];
        lines.forEach((el, i) => {
            el.classList.toggle('hl-dim', frag ? !frag.has(i + 1) : false);
        });
        gutterLines.forEach((el, i) => {
            el.classList.toggle('hl-dim', frag ? !frag.has(i + 1) : false);
        });
        this._updateFragmentUI();
        this._scrollToFragment(frag);
    }

    /* ── Scroll para o fragmento ──
     *
     * targetTop: calculado MATEMATICAMENTE como (firstLn - 1) × lhPx.
     * Não usa offsetTop dos gutter-line porque o gutter tem marginTop
     * negativo aplicado por _syncScrollStyles — o offsetTop dos filhos
     * reportaria posições já deslocadas pelo scroll atual, tornando o
     * cálculo circular e incorreto.
     *
     * startTop: lido de hlLayer.style.top (negado), que é a fonte de
     * verdade da posição visual atual. NÃO usa editorScroll.scrollTop:
     * sem listener de scroll ativo no editorScroll, o scrollTop nativo
     * fica em 0 mesmo enquanto hlLayer.style.top = '-350px', causando
     * salto visual no início de cada animação.
     *
     * Animação suave easeInOutQuart idêntica à do Reveal.js highlight plugin.
     */
    _scrollToFragment(frag) {
        const el = this._el;

        /* Cancela animação anterior se ainda estiver rodando */
        if (this._fragAnimID) {
            cancelAnimationFrame(this._fragAnimID);
            this._fragAnimID = null;
        }

        /* lhPx: altura de uma linha em px — atualizado a cada _updateHighlight */
        const lhPx = this._lhPx || (this._currentFz * _LH);

        /* targetTop: posição absoluta no conteúdo (coordenadas do codeArea) */
        let targetTop;
        if (!frag) {
            targetTop = 0;
        } else {
            const fragLines = [...frag].sort((a, b) => a - b);
            const firstLn = fragLines[0];
            const lastLn  = fragLines[fragLines.length - 1];

            const fragTop = (firstLn - 1) * lhPx;
            const fragBot = lastLn * lhPx;
            const fragH   = fragBot - fragTop;
            const viewH   = el.editorScroll.clientHeight || 0;

            /* Centraliza se o fragmento couber; alinha pelo topo se não couber */
            targetTop = fragTop + (Math.min(fragH, viewH) - viewH) / 2;
            targetTop = Math.max(0, targetTop);
        }

        /* Limita ao range real do conteúdo */
        const contentH = parseFloat(el.hlLayer.style.height) || el.hlLayer.scrollHeight;
        const viewH2   = el.editorScroll.clientHeight || 0;
        const maxTop   = Math.max(0, contentH - viewH2);
        targetTop      = Math.min(targetTop, maxTop);

        /* startTop: posição visual REAL atual — lida de hlLayer.style.top (negado).
         * editorScroll.scrollTop NÃO é confiável: sem listener ativo no editorScroll,
         * scrollTop fica em 0 enquanto hlLayer.style.top já está em -350px. */
        const startTop = -(parseFloat(el.hlLayer.style.top) || 0);

        if (Math.abs(startTop - targetTop) < 1) {
            this._syncScrollStyles(targetTop);
            return;
        }

        /* Animação suave easeInOutQuart (igual ao Reveal.js highlight plugin) */
        let progress = 0;
        const self = this;
        const step = () => {
            progress = Math.min(progress + 0.06, 1);
            const t = self._easeInOutQuart(progress);
            const scrollNow = startTop + (targetTop - startTop) * t;
            self._syncScrollStyles(scrollNow);
            if (progress < 1) {
                self._fragAnimID = requestAnimationFrame(step);
            } else {
                self._fragAnimID = null;
                self._syncScrollStyles(targetTop);
            }
        };
        this._fragAnimID = requestAnimationFrame(step);
    }

    /* Sincroniza hlLayer, codeInput e gutter com o scrollTop atual */
    _syncScrollStyles(top) {
        const el = this._el;
        el.hlLayer.style.top = -top + 'px';
        el.codeInput.style.top = -top + 'px';
        el.gutter.style.marginTop = -top + 'px';
    }

    /* Curva de aceleração idêntica à do Reveal.js */
    _easeInOutQuart(t) {
        return t < 0.5 ? 8 * t * t * t * t : 1 - 8 * (--t) * t * t * t;
    }

    _updateFragmentUI() {
        const { fragBar, fragLabel, fragPrev, fragNext } = this._el;
        const total = this._fragState.fragments.length;
        const cur = this._fragState.current;
        fragBar.style.display = total > 0 ? 'flex' : 'none';
        if (total > 0) {
            fragLabel.textContent = `${cur + 1} / ${total}`;
            fragPrev.disabled = (cur <= 0);
            fragNext.disabled = (cur >= total - 1);
        }
    }

    _goToFragment(idx) {
        const total = this._fragState.fragments.length;
        if (!total) return;
        this._fragState.current = Math.max(0, Math.min(total - 1, idx));
        this._applyFragment();
    }

    /* ── Sincroniza dimensões do code-inner para scroll H+V ─── */

    _syncEditorHeight() {
        const { hlLayer, codeArea, codeInner, codeInput, gutter, editorScroll } = this._el;

        let hlW = 0;
        let hlH = 0;
        let gutterH = 0;

        const pos = String(this._opts.terminalPosition)
            .trim()
            .toLowerCase();

        if (['top', 'bottom', 'left', 'right'].includes(pos)) {
            /* ------------------------------------------- */
            /* WBS: */
            // altura de cada linha
            // const h = this._currentFz  * _LH; // 35.2
            // const h = parseFloat(gutter.querySelector('.gutter-line').style.height); // 35.2
            // número de linhas do código (n)
            // const n = this._el.codeInput.value.split('\n').length;
            /* ------------------------------------------- */

            const pos = String(this._opts.terminalPosition ?? "right")
                .trim()
                .toLowerCase();
            const _isVert = pos === "top" || pos === "bottom";

            // const _isVert = (this._opts.terminalPosition === 'bottom' || this._opts.terminalPosition === 'top');

            const _eLines = this._opts.editorLines   !== undefined ? parseInt(this._opts.editorLines,   10) : NaN;
            const _tLines = this._opts.terminalLines !== undefined ? parseInt(this._opts.terminalLines, 10) : NaN;

            // _M --> data-terminal-lines
            // _N --> data-editor-lines
            let _N = isNaN(_eLines) ? (isNaN(_tLines) ? 3 : _tLines) : _eLines;
            let _M = isNaN(_tLines) ? _N : _tLines;

            let  _lineH        = this._currentFz  * _LH * _N;
            let  _outputHeight = this._currentTfz * _LH * _M;

            const r = this._container;
            const editorHeaderHeight = r.querySelector('.ct-toolbar')            ?.offsetHeight ?? 42;
            const editorPanelHeight  = r.querySelector('.ct-editor-pane-header') ?.offsetHeight ?? 32;
            const ResizeHeight       = r.querySelector('.ct-resizer')             ?.offsetHeight ??  5;
            const outputPanelHeight  = r.querySelector('.ct-output-pane-header') ?.offsetHeight ?? 32;
            const statusBar          = r.querySelector('.ct-statusbar')           ?.offsetHeight ?? 26;
            // console.log(editorHeaderHeight, editorPanelHeight, _lineH, ResizeHeight, outputPanelHeight, _outputHeight, statusBar);
            // console.log(this._opts.terminalPosition );
            
            if (_lineH > 0) {
                let totalH;
                if (_isVert) {
                    // _outputHeight = hlW + 'px';
                    // _lineH = hlH + 'px';
                    // console.log('Bottom/Top', "_isVert:", _isVert, editorHeaderHeight, editorPanelHeight, _lineH, ResizeHeight, outputPanelHeight, _outputHeight, statusBar);

                    totalH =
                        editorHeaderHeight +    /* <div class="ct-toolbar">            */
                        editorPanelHeight  +    /* <div class="ct-editor-pane-header"> */
                        _lineH             +    /* corpo do editor (N linhas)          */
                        ResizeHeight       +    /* <div class="ct-resizer">            */
                        outputPanelHeight  +    /* <div class="ct-output-pane-header"> */
                        _outputHeight      +    /* corpo do output (M linhas)          */
                        statusBar;             /* <div class="ct-statusbar">           */
    
                    /* sepbar exato para _applySepbar() reproduzir a divisão editor/output:
                    avail  = workspace sem resizer = editH + termH
                    sepbar = termH / avail × 100                                    */
                    if (this._opts.sepbar === undefined) {
                        const editH = editorPanelHeight + _lineH;
                        const termH = outputPanelHeight + _outputHeight;
                        this._opts.sepbar = termH / (editH + termH) * 100;
                    }
                } else {
                    // console.log('Right/Left', "_isVert:", _isVert, 'editorHeaderHeight:', editorHeaderHeight, 'editorPanelHeight:', editorPanelHeight, '_lineH:',_lineH, 'statusBar:',statusBar);

                    totalH =
                        editorHeaderHeight +    /* <div class="ct-toolbar">            */
                        editorPanelHeight  +    /* <div class="ct-editor-pane-header"> */
                        _lineH             +    /* corpo do editor (N linhas)          */
                        statusBar;              /* <div class="ct-statusbar">           */
                }

                const forcedH = this._lockContainerHeight;

                if (forcedH !== null) {
                    const h = forcedH + 'px';
                    this._container.style.height = h;
                    this._container.style.maxHeight = h;
                    this._container.style.minHeight = h;
                } else {
                    this._container.style.height = totalH + 'px';
                    this._container.style.maxHeight = totalH + 'px';
                    this._container.style.minHeight = totalH + 'px';
                }
            }

            // Número de linhas
            let lastLine = r.querySelector('.hl-line:last-child');
            // let cI = r.querySelector('.ct-code-input');
            let nL = parseInt(lastLine.dataset.ln, 10); 

            // Altura de uma linha no editor
            // let lHeight = cI.offsetHeight / nL;
            let lHeight  = this._currentFz * _LH;

            // Altura ocupada por todas as linhas no editor
            // const hlH = Math.min(_N, nL) * lHeight;
            hlH = Math.min(_N, nL) * lHeight;

            // Largura ocupada pelo editor
            // hlLayer.scrollWidth hlLayer.clientWidth hlLayer.offsetWidth totalW;
                // const { workspace, resizer } = this._el;
                // const totalW = workspace.offsetWidth || this._container.offsetWidth;
                // const rw = resizer.offsetWidth || 5;
                // const avail = totalW - rw;
            hlW = hlLayer.offsetWidth; 

            // Altura do gutter
            gutterH = gutter.clientHeight;

            // Largura da linha que ocupa a maior quantidade de caracteres
                // Alternativa
                // let ctCode = r.querySelector('.hl-line');
                // const ctCode = document.querySelector('.hl-line');
                // const w = ctCode.getBoundingClientRect().width;
                // console.log(w);
            const lines = r.querySelectorAll('.hl-line');
            const ctx = document.createElement('canvas').getContext('2d');
            const sampleLine = lines[0];
            const style = getComputedStyle(sampleLine);
            ctx.font = `${style.fontSize} ${style.fontFamily}`;
            // console.log(ctx.font);
            let maxWidth = 0;
            let longestLine = null;
            for (const line of lines) {
                const text = line.textContent;
                const width = ctx.measureText(text).width;
                if (width > maxWidth) {
                    maxWidth = width;
                    longestLine = line;
                }
            }
            // console.log('Largura máxima:', maxWidth);
            // console.log('Linha:', longestLine?.dataset.ln);
            hlW = maxWidth; // largura ocupada pela linha com mais caracteres
        }

        /* codeArea: define o conteúdo scrollável dentro do editorScroll.
         * Altura = hlH (conteúdo real); largura = hlW (linha mais longa). */
        codeArea.style.minHeight    = hlH + 'px';
        codeArea.style.height       = hlH + 'px';
        codeArea.style.minWidth     = hlW + 'px';
        codeArea.style.width        = hlW + 'px';

        /* codeInner cresce com o codeArea via flex:1 no CSS,
         * mas fixamos largura explícita para evitar reflows durante scroll. */
        codeInner.style.minHeight   = hlH + 'px';
        codeInner.style.height      = hlH + 'px';
        codeInner.style.minWidth    = hlW + 'px';
        codeInner.style.width       = hlW + 'px';

        /* hlLayer e codeInput são position:absolute dentro do codeInner.
         * Precisam de dimensões explícitas para não causar reflow ao scrollar. */
        hlLayer.style.width         = (hlW) + 'px';
        hlLayer.style.height        = (gutterH) + 'px';
        codeInput.style.height      = (gutterH) + 'px';
        codeInput.style.width       = (hlW) + 'px';

        // console.log(hlW, codeW, this._container.offsetWidth);
        // console.log(hlLayer.offsetWidth, hlLayer.scrollWidth, hlLayer.clientWidth, maxWidth );
        // console.log(hlH);
    }





    /* ── Largura de um caractere (cache por font-size) ──────── */
    _getCharWidth() {
        const fs = parseFloat(this._el.root.style.getPropertyValue('--editor-fs')) || 20;
        /* cache como objeto { value, fs } — nunca atribuir propriedade em número primitivo */
        if (this._cachedChW && this._cachedChW.fs === fs) return this._cachedChW.value;
        const probe = document.createElement('span');
        probe.style.cssText = [
            `font-family:${this._el.root.style.getPropertyValue('--font-editor') || "'JetBrains Mono','Consolas',monospace"}`,
            `font-size:${fs}px`,
            'position:absolute', 'visibility:hidden', 'white-space:pre',
            'top:-9999px', 'left:-9999px',
        ].join(';');
        probe.textContent = 'MMMMMMMMMM';
        document.body.appendChild(probe);
        const w = probe.getBoundingClientRect().width / 10;
        document.body.removeChild(probe);
        this._cachedChW = { value: w, fs };
        return w;
    }

    /* ── Ajusta o resizer ao conteúdo do editor ──────────────
     * Regra:
     *   - Calcula a largura ideal para exibir a linha mais longa.
     *   - Se largura ideal <= 50% do workspace → posiciona em 50%.
     *   - Se largura ideal >  50%              → posiciona na
     *     largura ideal, limitada ao máximo (totalW − 200 px).
     * Só age em layout horizontal (right/left); ignora top/bottom.
    ─────────────────────────────────────────────────────────── */
    _fitEditorToContent() {
        /* Não sobrescreve posição definida manualmente pelo usuário */
        if (this._userResized) return;
        const { workspace, editorPane, resizer, gutter } = this._el;

        const pos = String(this._opts.terminalPosition || 'right')
            .trim()
            .toLowerCase();

        if (['top', 'bottom'].includes(pos))
            return;

        // const pos = this._opts.terminalPosition || 'right';
        // if (pos === 'top' || pos === 'bottom') return;

        const totalW = workspace.offsetWidth || this._container.offsetWidth;
        if (!totalW) return;

        const resizerW = resizer.offsetWidth || 5;
        const gutterW = gutter.offsetWidth || 52;

        /* Invalida cache de largura do caractere se a fonte ainda não
           carregou (document.fonts.status !== 'loaded').
           Garante medição correta mesmo na primeira chamada. */
        if (document.fonts && document.fonts.status !== 'loaded') {
            this._cachedChW = 0;
        }
        const chW = this._getCharWidth();

        /* Expande tabs respeitando o tab-size definido no CSS do elemento.
           Lê via getComputedStyle para funcionar independente do valor configurado. */
        const code = this._el.codeInput.value;
        const TAB = parseInt(getComputedStyle(this._el.hlLayer).getPropertyValue('tab-size'), 10) || 4;
        const maxCols = code.split('\n').reduce((mx, ln) => {
            let col = 0;
            for (const ch of ln) {
                if (ch === '\t') col = Math.ceil((col + 1) / TAB) * TAB;
                else col++;
            }
            return Math.max(mx, col);
        }, 0);
        const padL = 12, padR = 16;

        /* largura em px para exibir a linha mais longa sem scroll */
        const ideal = gutterW + padL + maxCols * chW + padR + resizerW;
        const center = Math.floor(totalW / 2);
        const maxW = totalW - 200;

        /* conteúdo cabe nos 50% → fica em 50%;
           só expande se ultrapassar, até o limite máximo */
        const target = ideal > center ? Math.min(ideal, maxW) : center;
        const clamped = Math.max(200, target);

        editorPane.style.width = clamped + 'px';
        editorPane.style.flexShrink = '0';
        editorPane.style.flexGrow = '0';
    }

    /* ── Cursor ───────────────────────────────────────────────── */
    _updateCursor() {
        const el = this._el;
        const val = el.codeInput.value;
        const pos = el.codeInput.selectionStart;
        const bef = val.slice(0, pos);
        const ln = (bef.match(/\n/g) || []).length + 1;
        const col = pos - bef.lastIndexOf('\n');
        this._activeLine = ln;
        el.cursorInfo.textContent = `Ln ${ln}, Col ${col}`;
        el.gutter.querySelectorAll('.gutter-line').forEach((s, i) =>
            s.classList.toggle('active', i + 1 === ln));
        el.editDot.classList.toggle('edited', val !== this._defaultCode);
    }

    /* ── Font size ────────────────────────────────────────────── */
    _setFontSize(n) {
        this._currentFz = Math.max(this._FZ_MIN, Math.min(this._FZ_MAX, n));
        this._el.fzVal.textContent = this._currentFz;
        this._cachedChW = 0;
        this._applyFontSizes();
        this._updateHighlight();
    }

    _setTerminalFontSize(n) {
        this._currentTfz = Math.max(this._FZ_MIN, Math.min(this._FZ_MAX, n));
        this._el.tfzVal.textContent = this._currentTfz;
        /* --size: px / 12 (convenção jquery.terminal) */
        const s = this._currentTfz / 12;
        this._el.termContainer.style.setProperty('--size', s.toFixed(4));
    }

    /* ── Status bar ───────────────────────────────────────────── */
    _setStatus(cls, msg) {
        this._el.statusMsg.textContent = msg;
        this._el.statusMsg.className = cls;
    }

    /* ══════════════════════════════════════════════════════════
       _initConsole — carrega jQuery, jquery.terminal e Pyodide,
       depois cria o terminal diretamente no div do output pane.
       Equivalente ao main() do pyodideterminal.html, mas sem iframe.
    ══════════════════════════════════════════════════════════ */
    async _initConsole() {
        const el = this._el;
        const mode = this._currentMode;

        /* Mostra loading */
        el.termContainer.innerHTML = `
            <div class="py-term-loading">
                <div class="py-term-spinner"></div>
                <span>Carregando Pyodide [${mode}]…</span>
            </div>`;
        this._setStatus('running', `Carregando Pyodide [${mode}]…`);
        el.outStatus.textContent = '';
        this._consoleReady = false;
        this._term = null;
        this._interpreter = null;
        this._runScript = null;

        try {
            /* 1 ── jQuery + jquery.terminal já carregados via <script> no HTML.
               Aguarda apenas que $.fn.terminal esteja disponível (deferred). */
            await new Promise((resolve, reject) => {
                const check = () => {
                    if (window.$ && window.$.fn && window.$.fn.terminal) resolve();
                    else if (document.readyState === 'complete') reject(new Error('jquery.terminal não carregou'));
                    else setTimeout(check, 30);
                };
                check();
            });

            const $ = window.$;
            if (!$ || !$.fn || !$.fn.terminal)
                throw new Error('jquery.terminal não carregou');

            /* 2 ── Pyodide (singleton por modo — partilhado entre widgets) */
            const pyodide = await _getPyodide(mode);
            this._pyodide = pyodide;

            /* ── stdin via prompt() síncrono ────────────────────────────
               Pyodide 0.29.x apenas suporta stdin síncrono.
               Usamos prompt() do browser (igual ao pyodideterminal.html)
               e ecoamos a entrada no terminal para o utilizador ver.
               stdin é configurado por instância — cada widget redireciona
               para o seu próprio readStdin durante a execução.
            ─────────────────────────────────────────────────────────── */
            let _stdinPrompt = 'stdin →';
            const readStdin = () => {
                const currentPrompt = _stdinPrompt;
                _stdinPrompt = 'stdin →';
                if (term) echo(currentPrompt);
                const result = prompt(currentPrompt);
                return result ?? '';
            };
            /* Regista stdin desta instância no pyodide partilhado.
               Cada instância sobrescreve stdin quando executa — isolamento
               correcto porque só um widget executa de cada vez (lock REPL). */
            pyodide.setStdin({ stdin: readStdin });

            /* 3 ── Configura console REPL Pyodide */
            let { repr_shorten, BANNER, PyodideConsole } =
                pyodide.pyimport('pyodide.console');

            //BANNER = `Welcome to the Pyodide ${pyodide.version} terminal emulator 🐍\n` + BANNER;
            // BANNER = `Pyodide ${pyodide.version} – ` + BANNER;

            let pythonVersion = BANNER.split(/\r?\n/)[0].match(/^Python\s+\d+\.\d+\.\d+/)?.[0];
            let bannerStatus = `Pyodide ${pyodide.version} / ${pythonVersion}`;
            // let bannerStatus = `Pyodide ${pyodide.version} / ${BANNER.split(/\r?\n/)[0].split(' on ')[0]}`;
            //let bannerStatus = `Pyodide ${pyodide.version} – ` + BANNER;

            const sbPython = this._container.querySelector(`#${this._uid('sb-python')}`);
            if (sbPython)
                sbPython.textContent = bannerStatus;

            BANNER = ``;


            /* Globals isolados por instância — cada widget tem o seu próprio
               espaço de nomes Python. Variáveis de um widget não "vazam"
               para outro mesmo partilhando o runtime Pyodide.             */
            /* Descarta globals anteriores se for um reload */
            if (this._instanceGlobals) {
                try { this._instanceGlobals.destroy(); } catch (_) { }
            }
            this._instanceGlobals = pyodide.globals.get('dict')();
            const instanceGlobals = this._instanceGlobals;

            /* PyodideConsole sobre os globals desta instância.
               Variáveis criadas no REPL ficam em instanceGlobals.         */
            const pyconsole = PyodideConsole(instanceGlobals);

            const namespace = pyodide.globals.get('dict')();
            const await_fut = pyodide.runPython(`
import builtins
from pyodide.ffi import to_js

async def await_fut(fut):
    res = await fut
    if res is not None:
        builtins._ = res
    return to_js([res], depth=1)

await_fut
`, { globals: namespace });
            namespace.destroy();

            const ps1 = '>>> ', ps2 = '... ';

            function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

            /* forward-ref: term e echo declarados aqui, atribuídos após .terminal() */
            let term;
            const echo = (msg, ...opts) =>
                term.echo(
                    msg.replaceAll(']]', '&rsqb;&rsqb;').replaceAll('[[', '&lsqb;&lsqb;'),
                    ...opts
                );

            /* lock/unlock — garante que só um comando REPL corre de cada vez */
            async function lock() {
                let resolve;
                const ready = term.ready;
                term.ready = new Promise(r => (resolve = r));
                await ready;
                return resolve;
            }

            /* 4 ── interpreter do REPL (linha(s) digitadas no terminal) */
            const interpreter = async (command) => {
                const unlock = await lock();
                term.pause();
                for (const c of command.split('\n')) {
                    const escaped = c.replaceAll(/\u00a0/g, ' ');
                    const fut = pyconsole.push(escaped);
                    term.set_prompt(fut.syntax_check === 'incomplete' ? ps2 : ps1);
                    switch (fut.syntax_check) {
                        case 'syntax-error':
                            term.error(fut.formatted_error.trimEnd());
                            continue;
                        case 'incomplete':
                            continue;
                        case 'complete':
                            break;
                        default:
                            throw new Error(`Unexpected syntax_check: ${fut.syntax_check}`);
                    }
                    const wrapped = await_fut(fut);
                    try {
                        const [value] = await wrapped;
                        if (value !== undefined) {
                            echo(repr_shorten.callKwargs(value,
                                { separator: '\n<long output truncated>\n' }));
                        }
                        if (value instanceof pyodide.ffi.PyProxy) value.destroy();
                    } catch (e) {
                        if (e.constructor.name === 'PythonError') {
                            term.error((fut.formatted_error || e.message).trimEnd());
                        } else {
                            throw e;
                        }
                    } finally {
                        fut.destroy();
                        wrapped.destroy();
                    }
                }
                term.resume();
                await sleep(10);
                unlock();
            };
            this._interpreter = interpreter;

            /* 5 ── runScript: executa o código do editor com runPythonAsync
               • Antes da execução, redireciona sys.stdout para um objecto Python
                 que chama pyconsole.stdout_callback — mesma via do REPL, por isso
                 print(..., end=' ') e qualquer write() chegam ao terminal.
               • Restaura sys.stdout original após execução.
               • input() usa readStdin → linha digitada no terminal.
               • Variáveis ficam em pyodide.globals após execução. */
            const runScript = async (code) => {
                const unlock = await lock();
                /* Redireciona stdin para esta instância durante execução */
                pyodide.setStdin({ stdin: readStdin });
                try {
                    /* Instala stdout e stdin nos globals desta instância. */
                    instanceGlobals.set('_stdout_cb', pyconsole.stdout_callback);
                    instanceGlobals.set('_set_stdin_prompt', (s) => { _stdinPrompt = s || 'stdin →'; });
                    pyodide.runPython(`
import sys as _sys
import builtins as _builtins
_orig_stdout = _sys.stdout
_orig_input  = _builtins.input
class _CB:
    def write(self, s): _stdout_cb(s)
    def flush(self): pass
_sys.stdout = _CB()
def _patched_input(prompt=''):
    _set_stdin_prompt(str(prompt) if prompt else 'stdin →')
    return _orig_input()
_builtins.input = _patched_input
`, { globals: instanceGlobals });
                    /* Garante que if __name__ == '__main__' funcione no script */
                    instanceGlobals.set('__name__', '__main__');
                    await pyodide.runPythonAsync(code, { globals: instanceGlobals });
                } catch (e) {
                    if (e.constructor.name === 'PythonError') {
                        term.error(e.message.trimEnd());
                    } else {
                        term.error(String(e));
                    }
                } finally {
                    /* Restaura stdout original nos globals da instância */
                    try {
                        pyodide.runPython('_sys.stdout = _orig_stdout\n_builtins.input = _orig_input',
                            { globals: instanceGlobals });
                    } catch (_) { }
                    await sleep(10);
                    unlock();
                }
            };
            this._runScript = runScript;

            /* 6 ── Limpa container e cria terminal */
            el.termContainer.innerHTML = '';
            const initSize = (this._currentTfz / 12).toFixed(4);
            el.termContainer.style.setProperty('--size', initSize);

            term = $(el.termContainer).terminal(interpreter, {
                greetings: BANNER,
                prompt: ps1,
                completionEscape: false,
                /* Desabilita o wrap interno do jQuery Terminal.
                   O terminal calcula numChars baseado na largura do container
                   e quebra linhas nessa coluna — isso causa o word-wrap visual.
                   Com numChars muito alto, nenhuma linha é quebrada e o scroll
                   horizontal do .terminal-scroller assume o controlo. */
                numChars: 10000,
                completion: (command, callback) => {
                    callback(pyconsole.complete(command).toJs()[0]);
                },
                keymap: {
                    'CTRL+C': async () => {
                        pyconsole.buffer.clear();
                        term.enter();
                        echo('KeyboardInterrupt');
                        term.set_command('');
                        term.set_prompt(ps1);
                    },
                    'TAB': (event, original) => {
                        const cmd = term.before_cursor();
                        if (cmd.trim() === '') { term.insert('\t'); return false; }
                        return original(event);
                    },
                },
            });
            this._term = term;

            /* Redireciona stdout/stderr do pyconsole para o terminal.
               Com runPythonAsync os callbacks do pyconsole também são
               usados porque pyodide.globals é o mesmo namespace.      */
            pyconsole.stdout_callback = s => echo(s, { newline: false });
            pyconsole.stderr_callback = s => { term.error(s.trimEnd()); };

            /* Redireciona sys.stdout/stderr via pyconsole callbacks —
               mesma abordagem do pyodideterminal.js. O stdout_callback é
               chamado para cada write(), incluindo print(..., end=' ').   */
            pyodide.setStdout({ batched: s => echo(s) });
            pyodide.setStderr({ batched: s => { term.error(s); } });

            term.ready = Promise.resolve();

            pyodide._api.on_fatal = async (e) => {
                const isExit = e.name === 'Exit';
                term.error(isExit
                    ? `${e}\nPyodide exited and can no longer be used.`
                    : `Pyodide fatal error: ${e}\nSee browser console for details.`);
                await term.ready;
                term.pause();
                await sleep(15);
                term.pause();
            };

            /* 7 ── Pronto */
            this._consoleReady = true;
            this._setStatus('ok', 'Pyodide pronto');

        } catch (err) {
            console.error('[PyEditor] _initConsole error:', err);
            el.termContainer.innerHTML = `
                <div class="py-term-loading" style="color:#c00;">
                    <span>⚠ Erro ao carregar Pyodide</span>
                    <span style="font-size:11px;max-width:280px;text-align:center">${_pyEsc(String(err))}</span>
                </div>`;
            this._setStatus('err', 'Erro ao carregar Pyodide');
        }
    }

    /* ── Executa o código do editor no terminal ───────────────── */
    _runCode() {
        const el = this._el;
        const code = el.codeInput.value.trim();
        if (!code) return;

        if (!this._consoleReady || !this._term || !this._runScript) {
            this._setStatus('running', 'Aguardando Pyodide…');
            const tid = setInterval(() => {
                if (this._consoleReady) { clearInterval(tid); this._runCode(); }
            }, 300);
            setTimeout(() => clearInterval(tid), 20000);
            return;
        }

        el.btnRun.disabled = true;
        this._setStatus('running', 'Executando…');
        this._term.echo('\r'); /* separador visual */

        /* Usa runScript (runPythonAsync) para execução completa do script,
           incluindo input(), loops, funções definidas ficam no REPL depois. */
        this._runScript(code)
            .then(() => {
                this._setStatus('ok', 'Concluído!');
                el.btnRun.disabled = false;
            })
            .catch(err => {
                console.error('[PyEditor] run error:', err);
                this._setStatus('err', 'Erro');
                el.btnRun.disabled = false;
            });
    }

    /* ── Destrói e reinicia o console ────────────────────────── */
    _reloadConsole() {
        this._consoleReady = false;
        if (this._term) {
            try { this._term.destroy(); } catch (_) { }
            this._term = null;
        }
        /* Sinaliza ao _initConsole que deve criar novos globals limpos.
           O destroy() real acontece dentro do _initConsole, que tem
           acesso ao pyodide necessário para chamar .destroy().         */
        this._instanceGlobals = this._instanceGlobals || null;
        this._interpreter = null;
        this._runScript = null;
        this._initConsole();
    }

    /* ── Alternância full / light ─────────────────────────────── */
    _setMode(mode) {
        const el = this._el;
        this._currentMode = mode;
        el.modeBadge.textContent = mode;
        el.modeBadge.className = 'py-mode-badge' + (mode === 'light' ? ' light' : '');
        el.sbMode.querySelector('span').textContent = mode;
        this._reloadConsole();
    }

    /* ── Sepbar inicial ───────────────────────────────────────── */
    _applySepbar() {
        const opts = this._opts;

        const pos = String(opts.terminalPosition || 'right')
            .trim()
            .toLowerCase();

        const isVert = pos === 'top' || pos === 'bottom';

        // const pos = opts.terminalPosition || 'right';
        // const isVert = pos === 'top' || pos === 'bottom';

        const { workspace, editorPane, resizer, outputPane } = this._el;

        /* Garante cursor correto no resizer */
        resizer.style.cursor = isVert ? 'row-resize' : 'col-resize';

        const applyH = (totalW) => {
            const rw = resizer.offsetWidth || 5;
            const avail = totalW - rw;
            if (opts.sepbar !== undefined) {
                const editW = avail - Math.round(avail * opts.sepbar / 100);
                editorPane.style.width = editW + 'px';
                editorPane.style.flexShrink = '0';
                editorPane.style.flexGrow = '0';
            } else {
                this._fitEditorToContent();
            }
        };

        const applyV = (totalH) => {
            const pct = opts.sepbar !== undefined ? opts.sepbar / 100 : 0.5;
            const rh = resizer.offsetHeight || 5;
            const avail = totalH - rh;
            if (avail > 0) {
                const termH = Math.round(avail * pct);
                const editH = avail - termH;
                outputPane.style.flexBasis = termH + 'px';
                outputPane.style.flexShrink = '0';
                outputPane.style.flexGrow = '0';
                editorPane.style.flexBasis = editH + 'px';
                editorPane.style.flexShrink = '0';
                editorPane.style.flexGrow = '0';
            } else {
                outputPane.style.flexBasis = (pct * 100) + '%';
                outputPane.style.flexShrink = '0';
                outputPane.style.flexGrow = '0';
                editorPane.style.flexBasis = ((1 - pct) * 100) + '%';
                editorPane.style.flexShrink = '0';
                editorPane.style.flexGrow = '0';
            }
        };

        if (!isVert) {
            const totalW = workspace.offsetWidth || this._container.offsetWidth;
            if (totalW > 0) {
                applyH(totalW);
            } else {
                if (!this._sepbarROH) {
                    this._sepbarROH = new ResizeObserver(entries => {
                        for (const e of entries) {
                            const w = e.contentRect.width;
                            if (w > 0) {
                                this._sepbarROH.disconnect();
                                this._sepbarROH = null;
                                applyH(w);
                                this._updateHighlight();
                            }
                        }
                    });
                    this._sepbarROH.observe(workspace);
                }
            }
        } else {
            const totalH = workspace.offsetHeight || this._container.offsetHeight;
            if (totalH > 0) {
                applyV(totalH);
            } else {
                applyV(0);
                if (!this._sepbarROV) {
                    this._sepbarROV = new ResizeObserver(entries => {
                        for (const e of entries) {
                            const h = e.contentRect.height;
                            if (h > 0) {
                                this._sepbarROV.disconnect();
                                this._sepbarROV = null;
                                applyV(h);
                                this._updateHighlight();
                            }
                        }
                    });
                    this._sepbarROV.observe(workspace);
                }
            }
        }
    }

    /* ── Reposiciona os painéis após drag-to-snap ─────────────── */
    _applyPosition(newPos) {
        this._userResized = false;

        /* congela a altura atual do widget antes de trocar a orientação */
        this._lockContainerHeight = this._container.getBoundingClientRect().height;

        const { workspace, editorPane, resizer, outputPane } = this._el;
        const dirMap = { right: 'row', left: 'row-reverse', bottom: 'column', top: 'column-reverse' };
        const isVert = newPos === 'top' || newPos === 'bottom';

        this._opts.terminalPosition = newPos;
        workspace.style.flexDirection = dirMap[newPos];

        [editorPane, outputPane].forEach(p => {
            p.style.width = p.style.height = p.style.flexBasis =
                p.style.flexShrink = p.style.flexGrow = '';
        });

        if (isVert) {
            editorPane.style.borderRight = '';
            editorPane.style.borderBottom = '1px solid var(--border)';
            resizer.style.width = '100%';
            resizer.style.height = '5px';
            resizer.style.cursor = 'row-resize';
        } else {
            editorPane.style.borderBottom = '';
            editorPane.style.borderRight = '1px solid var(--border)';
            resizer.style.width = '5px';
            resizer.style.height = '100%';
            resizer.style.cursor = 'col-resize';
        }

        requestAnimationFrame(() => {
            this._applySepbar();
            this._updateHighlight();
            requestAnimationFrame(() => {
                this._lockContainerHeight = null;
            });
        });

        // requestAnimationFrame(() => {
        //     this._applySepbar();
        //     this._updateHighlight();

        //     /* libera o travamento só depois do recálculo do snap */
        //     this._lockContainerHeight = null;
        // });
    }

    /* ── Resizer drag (mouse + touch) ────────────────────────── */
    _initResizer() {
        const { resizer, workspace, editorPane, outputPane } = this._el;
        let dragging = false, startPos = 0, startSz = 0;

        const onStart = (cx, cy) => {

            const isVert = ['top', 'bottom'].includes(
                String(this._opts.terminalPosition || 'right')
                    .trim()
                    .toLowerCase()
            );
            //const isVert = ['top', 'bottom'].includes(this._opts.terminalPosition || 'right');

            dragging = true;
            this._userResized = true; /* usuário assumiu controle manual */
            startPos = isVert ? cy : cx;
            startSz = isVert ? outputPane.offsetHeight : editorPane.offsetWidth;
            resizer.classList.add('dragging');
            document.body.style.cursor = isVert ? 'row-resize' : 'col-resize';
            document.body.style.userSelect = 'none';
            /* Bloqueia eventos no terminal durante drag */
            this._el.termContainer.style.pointerEvents = 'none';
        };

        const onMove = (cx, cy) => {
            if (!dragging) return;

            const pos = String(this._opts.terminalPosition || 'right')
                .trim()
                .toLowerCase();
            const isVert = ['top', 'bottom'].includes(pos);
            // const pos = this._opts.terminalPosition || 'right';
            // const isVert = ['top', 'bottom'].includes(pos);

            if (!isVert) {
                const avail = workspace.offsetWidth - resizer.offsetWidth;
                const sign = pos === 'left' ? -1 : 1;
                const newW = Math.max(200, Math.min(avail - 200, startSz + sign * (cx - startPos)));
                editorPane.style.width = newW + 'px';
                editorPane.style.flexShrink = '0';
                editorPane.style.flexGrow = '0';
                this._syncEditorHeight(); /* sem _fitEditorToContent durante drag */
            } else {
                const avail = workspace.offsetHeight - resizer.offsetHeight;
                const sign = pos === 'top' ? 1 : -1;
                const newH = Math.max(60, Math.min(avail - 60, startSz + sign * (cy - startPos)));
                outputPane.style.flexBasis = newH + 'px';
                outputPane.style.height = outputPane.style.width = '';
                outputPane.style.flexShrink = '0'; outputPane.style.flexGrow = '0';
                editorPane.style.flexBasis = '0';
                editorPane.style.flexShrink = '1'; editorPane.style.flexGrow = '1';
                editorPane.style.height = editorPane.style.width = '';
            }
        };

        const onEnd = () => {
            if (!dragging) return;
            dragging = false;
            resizer.classList.remove('dragging');
            document.body.style.cursor = document.body.style.userSelect = '';
            this._el.termContainer.style.pointerEvents = '';
            this._updateHighlight();
        };

        resizer.addEventListener('mousedown', e => onStart(e.clientX, e.clientY));
        document.addEventListener('mousemove', e => onMove(e.clientX, e.clientY));
        document.addEventListener('mouseup', onEnd);
        resizer.addEventListener('touchstart', e => onStart(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
        document.addEventListener('touchmove', e => { if (dragging) onMove(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
        document.addEventListener('touchend', onEnd);
    }

    /* ── Drag-to-snap ─────────────────────────────────────────── */
    _initDragToSnap() {
        const { workspace, editorPane, outputPane, snapOverlay,
            editorDragH, outputDragH } = this._el;
        const zones = [...snapOverlay.querySelectorAll('.ct-snap-zone')];
        const opposites = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

        const startDrag = (pane, isEditor) => (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            const cx0 = e.touches ? e.touches[0].clientX : e.clientX;
            const cy0 = e.touches ? e.touches[0].clientY : e.clientY;

            const rect = pane.getBoundingClientRect();
            const ghost = document.createElement('div');
            ghost.className = 'ct-drag-ghost';
            ghost.style.cssText = `left:${rect.left}px;top:${rect.top}px;`
                + `width:${Math.min(rect.width, 280)}px;height:${Math.min(rect.height, 120)}px`;
            ghost.innerHTML = `
                <div style="padding:8px 12px;background:var(--bg-gutter);border-bottom:1px solid var(--border);
                     font-size:11px;font-family:var(--font-editor);display:flex;align-items:center;gap:6px;">
                  <span style="font-size:14px;">⠿</span>
                  <span style="color:var(--text-main);font-weight:600;">${isEditor ? '[ Editor ]' : '[ Console Python ]'}</span>
                </div>
                <div style="padding:10px 12px;font-size:11px;font-family:var(--font-editor);
                     color:var(--text-muted);font-style:italic;">
                  Solte em uma zona para reposicionar…
                </div>`;
            document.body.appendChild(ghost);
            pane.classList.add('ct-pane-dragging');
            snapOverlay.style.display = 'block';
            zones.forEach(z => z.classList.add('active'));

            let hovered = null;
            const ox = cx0 - rect.left, oy = cy0 - rect.top;

            const onMove = ev => {
                const cx = ev.touches ? ev.touches[0].clientX : ev.clientX;
                const cy = ev.touches ? ev.touches[0].clientY : ev.clientY;
                ghost.style.left = (cx - ox) + 'px';
                ghost.style.top = (cy - oy) + 'px';

                const wr = workspace.getBoundingClientRect();
                const T = 0.22;
                let hz = null;
                if (cx - wr.left < wr.width * T) hz = 'left';
                else if (cx - wr.left > wr.width * (1 - T)) hz = 'right';
                else if (cy - wr.top < wr.height * T) hz = 'top';
                else if (cy - wr.top > wr.height * (1 - T)) hz = 'bottom';

                if (hz !== hovered) {
                    zones.forEach(z => z.classList.remove('hover'));
                    if (hz) zones.find(z => z.dataset.zone === hz)?.classList.add('hover');
                    hovered = hz;
                    ghost.classList.toggle('snapping', !!hz);
                }
            };

            const onEnd = () => {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onEnd);
                document.removeEventListener('touchmove', onMove);
                document.removeEventListener('touchend', onEnd);
                ghost.remove();
                pane.classList.remove('ct-pane-dragging');
                snapOverlay.style.display = 'none';
                zones.forEach(z => z.classList.remove('active', 'hover'));
                if (!hovered) return;

                const newPos = isEditor ? opposites[hovered] : hovered;

                const currentPos = String(
                    this._opts.terminalPosition || 'right'
                ).trim().toLowerCase();

                if (newPos !== currentPos)
                    this._applyPosition(newPos);

                // const newPos = isEditor ? opposites[hovered] : hovered;
                // if (newPos !== (this._opts.terminalPosition || 'right'))
                //     this._applyPosition(newPos);

            };

            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onEnd);
            document.addEventListener('touchmove', onMove, { passive: true });
            document.addEventListener('touchend', onEnd);
        };

        editorDragH.addEventListener('mousedown', startDrag(editorPane, true));
        editorDragH.addEventListener('touchstart', startDrag(editorPane, true), { passive: true });
        outputDragH.addEventListener('mousedown', startDrag(outputPane, false));
        outputDragH.addEventListener('touchstart', startDrag(outputPane, false), { passive: true });
    }

    /* ── Bind all events ─────────────────────────────────────── */
    _bindAll() {
        const el = this._el;
        const self = this;

        /* ############################################################################### */
        // Se não aplicar el.editorScroll.addEventListener('scroll', () => {...}
        // evita-se reflow no scroll
        /* ###################################### */

            // Método anterior:
                // el.editorScroll.addEventListener('scroll', () => {
                //     const scrollTop = el.editorScroll.scrollTop;
                //     const scrollLeft = el.editorScroll.scrollLeft;

                //     // el.hlLayer.style.top = -scrollTop + 'px';
                //     // el.hlLayer.style.left = -scrollLeft + 'px';
                //     // WBS - fix: reflow no scroll
                //     el.hlLayer.style.transform =
                //         `translate(${-scrollLeft}px, ${-scrollTop}px)`;

                //     // el.codeInput.style.top = -scrollTop + 'px';
                //     // el.codeInput.style.left = -scrollLeft + 'px';
                //     // WBS - fix: reflow no scroll
                //     el.codeInput.style.transform =
                //         `translate(${-scrollLeft}px, ${-scrollTop}px)`;

                //     // Gutter agora usa margin-top negativo para scroll
                //     // el.gutter.style.marginTop = -scrollTop + 'px';
                //     // WBS - fix: reflow no scroll
                //     el.gutter.style.transform = 
                //         `translateY(${-scrollTop}px)`;
                // });


            // Método atual:
            // let raf = null;
            // el.editorScroll.addEventListener('scroll', () => {
            //     const scrollTop = el.editorScroll.scrollTop;
            //     const scrollLeft = el.editorScroll.scrollLeft;
            //     if (raf) return;
            //     raf = requestAnimationFrame(() => {
            //         el.hlLayer.style.transform =
            //             `translate(${-scrollLeft}px, ${-scrollTop}px)`;

            //         el.codeInput.style.transform =
            //             `translate(${-scrollLeft}px, ${-scrollTop}px)`;

            //         el.gutter.style.transform = 
            //             `translateY(${-scrollTop}px)`;

            //         raf = null;
            //     });
            // });
        /* ############################################################################### */
        


        /* Bloqueia scroll nativo do textarea (overflow:hidden no CSS) */
        el.codeInput.addEventListener('scroll', () => {
            el.codeInput.scrollTop = 0;
            el.codeInput.scrollLeft = 0;
        });

        /* Cursor */
        ['keyup', 'click', 'mouseup'].forEach(ev =>
            el.codeInput.addEventListener(ev, () => self._updateCursor()));

        /* Input */
        el.codeInput.addEventListener('input', () => {
            self._updateHighlight(); self._updateCursor();
        });

        /* Teclado: Tab, auto-pairs, Ctrl+Enter, auto-indent */
        el.codeInput.addEventListener('keydown', e => {
            if (e.key === 'Tab') {
                e.preventDefault();
                const s = el.codeInput.selectionStart, en = el.codeInput.selectionEnd;
                const v = el.codeInput.value;
                if (s === en) {
                    el.codeInput.value = v.slice(0, s) + '    ' + v.slice(en);
                    el.codeInput.selectionStart = el.codeInput.selectionEnd = s + 4;
                } else {
                    const lines = v.split('\n');
                    let pos = 0, ls = -1, le = -1;
                    for (let i = 0; i < lines.length; i++) {
                        const len = lines[i].length + 1;
                        if (pos <= s && ls === -1) ls = i;
                        if (pos + len > en) { le = i; break; }
                        pos += len;
                    }
                    if (le === -1) le = lines.length - 1;
                    for (let i = ls; i <= le; i++)
                        lines[i] = e.shiftKey ? lines[i].replace(/^    /, '') : '    ' + lines[i];
                    el.codeInput.value = lines.join('\n');
                }
                self._updateHighlight(); return;
            }
            const pairs = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
            if (pairs[e.key] && el.codeInput.selectionStart === el.codeInput.selectionEnd) {
                e.preventDefault();
                const s = el.codeInput.selectionStart, v = el.codeInput.value;
                el.codeInput.value = v.slice(0, s) + e.key + pairs[e.key] + v.slice(s);
                el.codeInput.selectionStart = el.codeInput.selectionEnd = s + 1;
                self._updateHighlight(); return;
            }
            /* ── Executar: Ctrl+Enter ou Cmd+Enter ── */
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault(); self._runCode(); return;
            }

            /* ── Comentar/descomentar: Ctrl+/ ou Cmd+/ ── */
            if (e.key === '/' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                const v = el.codeInput.value;
                const s = el.codeInput.selectionStart;
                const en = el.codeInput.selectionEnd;
                const lines = v.split('\n');
                /* descobre quais linhas estão na selecção */
                let pos = 0, ls = -1, le = -1;
                for (let i = 0; i < lines.length; i++) {
                    const len = lines[i].length + 1;
                    if (pos <= s && ls === -1) ls = i;
                    if (pos < en || (en === s && i === ls)) le = i;
                    if (pos + len > en && le !== -1) break;
                    pos += len;
                }
                if (ls === -1) ls = 0;
                if (le === -1) le = ls;
                /* se todas as linhas seleccionadas já começam com #, descomenta */
                const allCommented = lines.slice(ls, le + 1).every(l => /^(\s*)#/.test(l));
                for (let i = ls; i <= le; i++) {
                    if (allCommented) {
                        lines[i] = lines[i].replace(/^(\s*)# ?/, '$1');
                    } else {
                        const m = lines[i].match(/^(\s*)/);
                        lines[i] = (m ? m[1] : '') + '# ' + lines[i].trimStart();
                    }
                }
                /* reconstrói, mantendo selecção nas mesmas linhas */
                const before = lines.slice(0, ls).join('\n');
                const selected = lines.slice(ls, le + 1).join('\n');
                const after = lines.slice(le + 1).join('\n');
                const newVal = (before ? before + '\n' : '') + selected + (after ? '\n' + after : '');
                el.codeInput.value = newVal;
                /* reposiciona cursor */
                const newS = (before ? before.length + 1 : 0);
                const newE = newS + selected.length;
                el.codeInput.selectionStart = s <= newS ? newS : Math.min(s, newE);
                el.codeInput.selectionEnd = Math.min(newE, newVal.length);
                self._updateHighlight(); return;
            }

            /* ── Duplicar linha: Ctrl+D ou Cmd+D ── */
            if (e.key === 'd' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                const v = el.codeInput.value;
                const s = el.codeInput.selectionStart;
                const ls = v.lastIndexOf('\n', s - 1) + 1;
                const le = v.indexOf('\n', s);
                const line = le === -1 ? v.slice(ls) : v.slice(ls, le);
                const ins = '\n' + line;
                el.codeInput.value = v.slice(0, le === -1 ? v.length : le) + ins + v.slice(le === -1 ? v.length : le);
                const newPos = (le === -1 ? v.length : le) + ins.length;
                el.codeInput.selectionStart = el.codeInput.selectionEnd = newPos;
                self._updateHighlight(); return;
            }

            /* ── Mover linha: Alt+↑ / Alt+↓ ── */
            if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                e.preventDefault();
                const v = el.codeInput.value;
                const s = el.codeInput.selectionStart;
                const lines = v.split('\n');
                let pos = 0, li = 0;
                for (let i = 0; i < lines.length; i++) {
                    if (pos + lines[i].length >= s) { li = i; break; }
                    pos += lines[i].length + 1;
                }
                const dir = e.key === 'ArrowUp' ? -1 : 1;
                const ni = li + dir;
                if (ni < 0 || ni >= lines.length) return;
                [lines[li], lines[ni]] = [lines[ni], lines[li]];
                el.codeInput.value = lines.join('\n');
                /* move cursor para a nova posição da linha */
                let newPos = 0;
                for (let i = 0; i < ni; i++) newPos += lines[i].length + 1;
                newPos += Math.min(s - pos, lines[ni].length);
                el.codeInput.selectionStart = el.codeInput.selectionEnd = newPos;
                self._updateHighlight(); return;
            }

            /* ── Home inteligente: Home vai ao início do texto da linha ── */
            if (e.key === 'Home' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                const v = el.codeInput.value;
                const s = el.codeInput.selectionStart;
                const ls = v.lastIndexOf('\n', s - 1) + 1;
                const indent = v.slice(ls).match(/^\s*/)[0].length;
                const target = ls + (s === ls + indent ? 0 : indent);
                if (e.shiftKey) {
                    el.codeInput.selectionStart = Math.min(el.codeInput.selectionStart, target);
                    el.codeInput.selectionEnd = Math.max(el.codeInput.selectionEnd, target);
                } else {
                    el.codeInput.selectionStart = el.codeInput.selectionEnd = target;
                }
                return;
            }
            if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                const v = el.codeInput.value, s = el.codeInput.selectionStart;
                const ls = v.lastIndexOf('\n', s - 1) + 1;
                const cur = v.slice(ls, s);
                const ind = cur.match(/^(\s*)/)[1];
                const extra = cur.trimEnd().endsWith(':') ? '    ' : '';
                const ins = '\n' + ind + extra;
                el.codeInput.value = v.slice(0, s) + ins + v.slice(el.codeInput.selectionEnd);
                el.codeInput.selectionStart = el.codeInput.selectionEnd = s + ins.length;
                self._updateHighlight(); self._updateCursor(); return;
            }
        });

        /* Fragmentos */
        el.fragPrev.addEventListener('click', () => self._goToFragment(self._fragState.current - 1));
        el.fragNext.addEventListener('click', () => self._goToFragment(self._fragState.current + 1));

        /* Font size */
        document.getElementById(this._uid('fz-up'))
            .addEventListener('click', () => self._setFontSize(self._currentFz + 1));
        document.getElementById(this._uid('fz-dn'))
            .addEventListener('click', () => self._setFontSize(self._currentFz - 1));
        document.getElementById(this._uid('tfz-up'))
            .addEventListener('click', () => self._setTerminalFontSize(self._currentTfz + 1));
        document.getElementById(this._uid('tfz-dn'))
            .addEventListener('click', () => self._setTerminalFontSize(self._currentTfz - 1));

        /* Copiar */
        el.btnCopy.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(el.codeInput.value);
                const sp = el.btnCopy.querySelector('span');
                const orig = sp.textContent;
                sp.textContent = 'Copiado!';
                setTimeout(() => { sp.textContent = orig; }, 1500);
            } catch (_) { }
        });

        /* Restaurar */
        el.btnReset.addEventListener('click', () => {
            if (el.codeInput.value === self._defaultCode) return;
            if (!confirm('Restaurar o código inicial?')) return;
            el.codeInput.value = self._defaultCode;
            self._updateHighlight(); self._updateCursor();
        });

        /* Executar */
        el.btnRun.addEventListener('click', () => self._runCode());

        /* Recarregar console */
        el.btnReload.addEventListener('click', () => self._reloadConsole());

        /* Atalhos — abre/fecha modal */
        el.btnShortcuts.addEventListener('click', () => {
            el.shortcutsOverlay.style.display = 'flex';
        });
        el.shortcutsClose.addEventListener('click', () => {
            el.shortcutsOverlay.style.display = 'none';
        });
        el.shortcutsOverlay.addEventListener('click', e => {
            if (e.target === el.shortcutsOverlay)
                el.shortcutsOverlay.style.display = 'none';
        });
        /* Fechar com Escape */
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && el.shortcutsOverlay.style.display !== 'none') {
                el.shortcutsOverlay.style.display = 'none';
            }
        });

        /* Badge mode */
        el.modeBadge.addEventListener('click', () =>
            self._setMode(self._currentMode === 'full' ? 'light' : 'full'));

        /* Resize */
        this._initResizer();
        this._initDragToSnap();
        window.addEventListener('resize', () => {
            self._cachedChW = 0;
            self._updateHighlight();
            if (self._opts.sepbar === undefined) self._applySepbar();
        });
    }

    /* ── Init ────────────────────────────────────────────────── */
    _init() {
        this._el.codeInput.value = this._defaultCode;
        this._el.codeInput.spellcheck = false;          /* força via DOM — Firefox ignora o atributo HTML */
        this._el.codeInput.setAttribute('spellcheck', 'false');
        this._initFragments();
        this._updateHighlight();
        this._updateCursor();

        requestAnimationFrame(() => {
            this._applySepbar();
            this._updateHighlight();
        });

        /* Garante que o gutter.style.height seja definido mesmo quando
           o editor está num slide oculto (Reveal.js) e clientHeight=0
           no momento da inicialização. Observa o editorScroll e assim
           que tiver dimensões reais dispara _updateHighlight(). */
        if (typeof ResizeObserver !== 'undefined') {
            const self = this;
            const ro = new ResizeObserver(() => {
                const h = self._el.editorScroll.clientHeight;
                if (h > 0) {
                    ro.disconnect();
                    self._updateHighlight();
                }
            });
            ro.observe(this._el.editorScroll);
        }

        /* Segunda passagem após as fontes carregarem:
           invalida o cache de chW e recalcula o layout do resizer.
           Necessário porque _getCharWidth() pode ser chamado antes
           da fonte monospace estar disponível (retornaria valor errado). */
        if (document.fonts && typeof document.fonts.ready === 'object') {
            const self = this;
            document.fonts.ready.then(() => {
                self._cachedChW = 0;
                if (!self._userResized) self._fitEditorToContent();
            });
        }

        setTimeout(() => {
            const st = this._el.editorScroll.scrollTop;
            this._el.gutter.style.marginTop = -st + 'px';
        }, 0);


        /* Inicia o console Pyodide de forma assíncrona */
        this._initConsole().catch(err =>
            console.error('[PyEditor] initConsole falhou:', err));
    }
}

/* ═══════════════════════════════════════════════════════════════
   API pública
═══════════════════════════════════════════════════════════════ */
const PyEditor = {
    /**
     * PyEditor.create(selector, opts) → PyEditorInstance
     *
     * opts: fontSize, terminalFontSize, terminalPosition ('right'|'left'|'top'|'bottom'),
     *       sepbar, filename, spellcheck, autocomplete, autocorrect, autocapitalize,
     *       linenumbers, highlight,
     *       mode ('full'|'light'),   ← define /pyodide/{mode}/pyodide.mjs
     *       code
     */
    create(selector, opts = {}) {
        const container = typeof selector === 'string'
            ? document.querySelector(selector)
            : selector;
        if (!container) {
            console.error('[PyEditor] container não encontrado:', selector);
            return null;
        }
        return new PyEditorInstance(container, opts);
    }
};

window.PyEditor = PyEditor;