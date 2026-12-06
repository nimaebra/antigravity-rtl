/**
 * RTL for the Remote Control iframe. Extension only.
 */
(function () {
    if (window.__antigravity_rtl_injected) return;
    if (!document.getElementById('root')) return;
    window.__antigravity_rtl_injected = true;

    // ponytail: selectors match jetski 2.23. Add one when a bubble renders without dir.
    const BLOCKS = '.leading-relaxed > *:not(.md-table-host), [data-testid="conversation-view"] p, [data-testid="conversation-view"] li, [data-testid="user-input-step"], [data-testid="user-input-step"] > *:not(.md-table-host), label[for^="ask-opt-"]';
    const INPUTS = '[contenteditable="true"], [contenteditable="true"] p, textarea[data-testid="ask-question-writein"]';
    let isRTL = true;

    const style = document.createElement('style');
    style.id = 'antigravity-rtl-style';
    document.head.appendChild(style);

    const ZERO_WIDTH = /[\u200B-\u200F\uFEFF]/g;
    const URL_RE = /https?:\/\/[^\s"'“”‘’«»「」『』()[\]{}<>]+/gi;
    const RTL_LETTER_RANGE = '\\u0590-\\u05FF\\u0620-\\u064A\\u066E-\\u066F\\u0671-\\u06D3\\u06D5\\u06FA-\\u06FC\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF';
    const RTL_LETTER = new RegExp('[' + RTL_LETTER_RANGE + ']');
    const RTL_LETTERS_G = new RegExp('[' + RTL_LETTER_RANGE + ']', 'g');
    const ALL_LETTERS_G = /\p{L}/gu;
    const STRONG_LETTER = /\p{L}/u;
    const LATIN_PAREN_G = new RegExp('\\([^()' + RTL_LETTER_RANGE + ']*\\)', 'g');
    const SKIP_TAGS = new Set(['CODE', 'PRE', 'SCRIPT', 'STYLE', 'MATH', 'MJX-CONTAINER', 'SVG']);
    const MATH_CLASS_RE = /(?:^|\s)(?:katex|math|math-inline|math-block)(?:\s|$)/;
    const ANY_RTL_CHAR = /[\u0590-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
    const LATIN_LETTER = /[A-Za-z]/;
    const TRAILING_CLAUSE_PUNCT = /[:;,.!?)\]}\u2013\u2014]\s*$/;
    const LEADING_OPEN_BRACKET = /^\s*[(\[{]/;
    const QUOTED_SPAN_G = /"[^"\n]*"|“[^”\n]*”|«[^»\n]*»|「[^」\n]*」|『[^』\n]*』|(?<![A-Za-z])'[^'\n]*'(?![A-Za-z])|‘[^’\n]*’/g;
    const WORD_G = /\p{L}+(?:'\p{L}+)*/gu;
    const EN_QUOTE_VERB = /^(?:translate|define|say|type|write|enter|search|find|replace|copy|paste|read|echo|print|match|select|click|open)\b/i;
    const RTL_PUNCT_RE = /[\u060C\u061B\u061F]/;
    const STANDALONE_VAV_RE = /(?:^|\s)\u0648(?:\s|$)/;
    const EDITABLE_SELECTOR = '[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]';
    const PREWRAP_CLASS_RE = /(?:^|\s)(?:whitespace-pre-wrap|whitespace-pre|whitespace-pre-line|user-message-text)(?:\s|$)/;
    const BLOCK_DIR_SELECTOR = 'p[dir], li[dir], blockquote[dir], h1[dir], h2[dir], h3[dir], h4[dir], h5[dir], h6[dir], td[dir], th[dir], table[dir]';
    const INLINE_WRAPPER_TAGS = new Set(['STRONG', 'B', 'EM', 'I', 'A', 'SPAN', 'S', 'DEL', 'MARK', 'U', 'SMALL', 'SUB', 'SUP']);
    const PLAIN_LATIN_WORD = '(?:(?:--?|\\.|[@$/~#])(?=[A-Za-z])|[0-9]+(?=[A-Za-z]))?[A-Za-z](?:[A-Za-z0-9._/@#&+-]*[A-Za-z0-9+#*])?';
    const PLAIN_CONT_WORD = '[A-Za-z0-9](?:[A-Za-z0-9._/@#&+-]*[A-Za-z0-9+#*])?';
    const PLAIN_LATIN_RUN_RE = new RegExp('(?<![A-Za-z0-9_])' + PLAIN_LATIN_WORD + '(?:[ \\t]+' + PLAIN_CONT_WORD + ')*', 'g');
    const FLEX_GRID_RE = /^(?:inline-)?(?:flex|grid)$/;
    const WRAPPED_TEXT = new WeakMap();
    const OWNER_OF = new WeakMap();
    const REMOVED_BY_US = new WeakSet();
    const RECENT_RESTORE = new WeakMap();

    // Conservative first-strong check for <pre> so code with Persian strings stays LTR.
    function isFirstStrongRtl(text) {
        const first = (text || '').replace(ZERO_WIDTH, '').match(STRONG_LETTER);
        return !!first && RTL_LETTER.test(first[0]);
    }

    function isRtl(text) {
        return textDir(text) === 'rtl';
    }

    function textDir(text) {
        const clean = (text || '').replace(ZERO_WIDTH, '').replace(URL_RE, ' ').trim();
        if (!clean) return null;
        const first = clean.match(STRONG_LETTER);
        if (!first) return 'auto';
        if (RTL_LETTER.test(first[0])) return 'rtl';

        const withoutQuotes = clean.replace(QUOTED_SPAN_G, ' ');
        if (withoutQuotes !== clean && !RTL_LETTER.test(withoutQuotes)) {
            const unquotedCore = withoutQuotes.replace(LATIN_PAREN_G, ' ').trim();
            const unquotedWords = unquotedCore.match(WORD_G);
            if (unquotedWords && (
                unquotedWords.length >= 2 ||
                (unquotedWords.length === 1 && (!/:/.test(unquotedCore) || EN_QUOTE_VERB.test(unquotedCore)))
            )) {
                return 'ltr';
            }
        }

        const withoutLatinParens = clean.replace(LATIN_PAREN_G, ' ');
        if (STANDALONE_VAV_RE.test(withoutLatinParens)) return 'rtl';
        const rtlCount = (withoutLatinParens.match(RTL_LETTERS_G) || []).length;
        if (rtlCount < 2) return 'ltr';
        if (RTL_PUNCT_RE.test(withoutLatinParens)) return 'rtl';
        const allLetters = withoutLatinParens.match(ALL_LETTERS_G);
        const endsRtl = Boolean(allLetters && RTL_LETTER.test(allLetters[allLetters.length - 1]));
        const totalLetters = allLetters ? allLetters.length : 0;
        if (endsRtl && rtlCount >= 3) {
            const lastColon = withoutLatinParens.lastIndexOf(':');
            if ((lastColon !== -1 && RTL_LETTER.test(withoutLatinParens.slice(lastColon))) || (totalLetters - rtlCount) <= 28) {
                return 'rtl';
            }
        }
        return totalLetters > 0 && rtlCount / totalLetters >= 0.25 ? 'rtl' : 'ltr';
    }

    function isSkippedNode(node, skipNestedLists) {
        if (!node || node.nodeType !== 1) return false;
        const tag = (node.tagName || '').toUpperCase();
        if (SKIP_TAGS.has(tag)) return true;
        if (skipNestedLists && (tag === 'UL' || tag === 'OL')) return true;
        return typeof node.className === 'string' && MATH_CLASS_RE.test(node.className);
    }

    function collectProse(node, skipNestedLists, out) {
        if (!node || !node.childNodes) return;
        for (let i = 0; i < node.childNodes.length; i++) {
            const child = node.childNodes[i];
            if (child.nodeType === 3) {
                if (child.nodeValue) out.push(child.nodeValue);
            } else if (child.nodeType === 1 && !isSkippedNode(child, skipNestedLists)) {
                if ((!child.childNodes || child.childNodes.length === 0) && child.textContent) {
                    out.push(child.textContent);
                } else {
                    collectProse(child, skipNestedLists, out);
                }
            }
        }
    }

    function getProseText(el) {
        if (!el) return '';
        const tag = (el.tagName || '').toUpperCase();
        const isLi = tag === 'LI';
        if (!el.childNodes || el.childNodes.length === 0) {
            return el.textContent || '';
        }
        if (tag !== 'TABLE' && typeof el.querySelector === 'function') {
            const skipSelector = isLi
                ? 'code, pre, script, style, math, mjx-container, svg, .katex, .math, .math-inline, .math-block, ul, ol'
                : 'code, pre, script, style, math, mjx-container, svg, .katex, .math, .math-inline, .math-block';
            if (!el.querySelector(skipSelector)) {
                return el.textContent || '';
            }
        }
        const parts = [];
        collectProse(el, isLi, parts);
        let text = parts.join(' ').trim();
        if (!text && isLi) {
            const fallback = [];
            collectProse(el, false, fallback);
            text = fallback.join(' ').trim();
        }
        return text;
    }

    function setDir(el, dir) {
        if (dir == null) {
            if (el.hasAttribute('dir')) el.removeAttribute('dir');
        } else if (el.getAttribute('dir') !== dir) {
            el.setAttribute('dir', dir);
        }
    }

    function getSibling(el, list, step) {
        const direct = step < 0 ? el.previousSibling : el.nextSibling;
        if (direct !== undefined) return direct;
        if (!list) return null;
        const idx = list.indexOf(el);
        return idx >= 0 ? list[idx + step] : null;
    }

    function getAdjacentText(node, step) {
        let acc = '';
        let cur = node;
        while (cur) {
            const parent = cur.parentElement || (cur.parentNode && cur.parentNode.nodeType === 1 ? cur.parentNode : null);
            const list = parent && Array.isArray(parent.childNodes) ? parent.childNodes : null;
            let sib = getSibling(cur, list, step);
            while (sib) {
                const t = sib.nodeType === 3 ? (sib.nodeValue || '') : (sib.textContent || '');
                acc = step < 0 ? (t + acc) : (acc + t);
                if (/\S/.test(acc)) return acc;
                sib = getSibling(sib, list, step);
            }
            if (!parent || !INLINE_WRAPPER_TAGS.has((parent.tagName || '').toUpperCase())) break;
            cur = parent;
        }
        return acc;
    }

    function getNextSibling(node) {
        if (node.nextSibling !== undefined) return node.nextSibling;
        const p = node.parentNode;
        const list = p && Array.isArray(p.childNodes) ? p.childNodes : null;
        if (!list) return null;
        const idx = list.indexOf(node);
        return idx >= 0 && idx + 1 < list.length ? list[idx + 1] : null;
    }

    function findPlainBidiRanges(text, prevSibText, nextSibText) {
        if (!text || !LATIN_LETTER.test(text)) return [];

        const urlSpans = [];
        const urlRe = new RegExp(URL_RE.source, 'gi');
        let m;
        while ((m = urlRe.exec(text)) !== null) {
            urlSpans.push([m.index, m.index + m[0].length]);
        }

        const runs = [];
        const runRe = new RegExp(PLAIN_LATIN_RUN_RE.source, 'g');
        while ((m = runRe.exec(text)) !== null) {
            let start = m.index;
            let end = start + m[0].length;
            const ch = text[start];
            if (ch === '.' && start > 0 && /[./\w]/.test(text[start - 1])) {
                start += 1;
            } else if (ch === '-' && start > 0 && /[-\w]/.test(text[start - 1])) {
                while (start < end && text[start] === '-') start += 1;
            } else if ('@$/~#'.includes(ch) && start > 0 && !/[\s(\[{«"“'،؛:—–-]/.test(text[start - 1])) {
                start += 1;
            }
            if (start >= end) continue;

            const parenExt = text.slice(end).match(/^\s*\([A-Za-z0-9._/+#\s-]+\)(?=:(?:\s+[0-9\u06F0-\u06F9]|\s*[\u06F0-\u06F9]))/);
            if (parenExt) end += parenExt[0].length;

            if (urlSpans.some(([uStart, uEnd]) => start < uEnd && end > uStart)) continue;
            const slice = text.slice(start, end);
            if (!LATIN_LETTER.test(slice)) continue;
            runs.push({ start, end, text: slice });
        }

        if (runs.length === 0) return [];

        const ranges = [];
        for (let i = 0; i < runs.length; i++) {
            const r = runs[i];
            const before = text.slice(0, r.start);
            const after = text.slice(r.end);

            if ((before.trim() === '' && /[A-Za-z0-9]\s*$/.test(prevSibText || '')) ||
                (after.trim() === '' && /^\s*[A-Za-z0-9]/.test(nextSibText || ''))) {
                continue;
            }

            const lookahead = /^\s*:?\s*$/.test(after) ? (after + (nextSibText || '')) : after;
            const isLabelDigit = /^:(?:\s+[0-9\u06F0-\u06F9]|\s*[\u06F0-\u06F9])/.test(lookahead);
            const isCommaNext = (i + 1 < runs.length && /^\s*،\s*$/.test(text.slice(r.end, runs[i + 1].start))) ||
                (/^\s*،\s*$/.test(after) && /^\s*[A-Za-z0-9.@/-]/.test(nextSibText || ''));
            const isCommaPrev = (i > 0 && /^\s*،\s*$/.test(text.slice(runs[i - 1].end, r.start))) ||
                (/^\s*،\s*$/.test(before) && /[A-Za-z0-9+#*]\s*$/.test(prevSibText || ''));
            const isTechSymbol = /^(?:--?|\.|[@$/~#])[A-Za-z]/.test(r.text) || /[+#*]$/.test(r.text);

            if (isLabelDigit || isCommaNext || isCommaPrev || isTechSymbol) {
                ranges.push({ start: r.start, end: r.end });
            }
        }
        return ranges;
    }

    function unwrapTextNode(textNode, preserveCurrentValue) {
        const rec = WRAPPED_TEXT.get(textNode);
        if (!rec) return;
        WRAPPED_TEXT.delete(textNode);
        for (let i = 0; i < rec.owned.length; i++) {
            const n = rec.owned[i];
            OWNER_OF.delete(n);
            REMOVED_BY_US.add(n);
            if (n.parentNode && typeof n.parentNode.removeChild === 'function') {
                n.parentNode.removeChild(n);
            }
        }
        if (!preserveCurrentValue && textNode.parentNode) {
            RECENT_RESTORE.set(textNode, rec.orig);
            textNode.nodeValue = rec.orig;
        }
    }

    function wrapTextNode(textNode, ranges) {
        const parent = textNode.parentNode;
        if (!parent || typeof parent.insertBefore !== 'function' ||
            typeof document.createElement !== 'function' ||
            typeof document.createTextNode !== 'function') {
            return;
        }
        const orig = textNode.nodeValue || '';
        const prefix = orig.slice(0, ranges[0].start);
        const ref = getNextSibling(textNode);
        const owned = [];

        textNode.nodeValue = prefix;
        let cursor = ranges[0].start;
        for (let i = 0; i < ranges.length; i++) {
            const r = ranges[i];
            if (r.start > cursor) {
                const gap = document.createTextNode(orig.slice(cursor, r.start));
                parent.insertBefore(gap, ref);
                owned.push(gap);
            }
            const bdi = document.createElement('bdi');
            bdi.setAttribute('dir', 'ltr');
            bdi.setAttribute('data-rtl-wrap', 'ltr');
            bdi.appendChild(document.createTextNode(orig.slice(r.start, r.end)));
            parent.insertBefore(bdi, ref);
            owned.push(bdi);
            cursor = r.end;
        }
        if (cursor < orig.length) {
            const tail = document.createTextNode(orig.slice(cursor));
            parent.insertBefore(tail, ref);
            owned.push(tail);
        }

        WRAPPED_TEXT.set(textNode, { orig, prefix, owned });
        for (let i = 0; i < owned.length; i++) {
            OWNER_OF.set(owned[i], textNode);
        }
    }

    function isFlexOrGrid(el) {
        if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return false;
        const display = window.getComputedStyle(el)?.display || '';
        return FLEX_GRID_RE.test(display);
    }

    function updatePlainTextTokens(el, isRtlBlock) {
        if (!el || !el.childNodes) return;
        const snapshot = Array.from(el.childNodes);
        for (let i = 0; i < snapshot.length; i++) {
            const child = snapshot[i];
            if (OWNER_OF.has(child)) continue;

            if (child.nodeType === 3) {
                const nearest = typeof el.closest === 'function'
                    ? (el.closest('[dir]') || el.closest(BLOCK_DIR_SELECTOR))
                    : null;
                let effectiveRtl = nearest ? nearest.getAttribute('dir') === 'rtl' : isRtlBlock;
                if (el.hasAttribute && el.hasAttribute('data-rtl-isolate')) {
                    effectiveRtl = false;
                }

                const rec = WRAPPED_TEXT.get(child);
                if (rec) {
                    if (child.nodeValue !== rec.prefix) {
                        unwrapTextNode(child, true);
                    } else if (!effectiveRtl) {
                        unwrapTextNode(child, false);
                        continue;
                    } else {
                        continue;
                    }
                }

                if (!effectiveRtl || isFlexOrGrid(el)) continue;
                const prevSibText = getAdjacentText(child, -1);
                const nextSibText = getAdjacentText(child, 1);
                const ranges = findPlainBidiRanges(child.nodeValue || '', prevSibText, nextSibText);
                if (ranges.length > 0) {
                    wrapTextNode(child, ranges);
                }
            } else if (child.nodeType === 1) {
                if (isEditable(child) || isSkippedNode(child, false)) continue;
                if (child.hasAttribute && child.hasAttribute('data-rtl-wrap')) continue;
                updatePlainTextTokens(child, isRtlBlock);
            }
        }
    }

    function isInlineLtrToken(text, prevText, nextText) {
        const clean = (text || '').replace(ZERO_WIDTH, '').trim();
        if (!clean) return false;
        if (!LATIN_LETTER.test(clean) || ANY_RTL_CHAR.test(clean)) return false;
        if (TRAILING_CLAUSE_PUNCT.test(clean) || LEADING_OPEN_BRACKET.test(clean)) return false;
        const hasLeadingSym = /^[^A-Za-z0-9]/.test(clean);
        const hasTrailingSym = /[^A-Za-z0-9]$/.test(clean);
        if (!hasLeadingSym && !hasTrailingSym) return false;
        if (/[A-Za-z0-9]\s*$/.test(prevText || '') || /^\s*[A-Za-z0-9]/.test(nextText || '')) return false;
        return true;
    }

    function needsInlineIsolate(text, prevText, nextText) {
        const clean = (text || '').replace(ZERO_WIDTH, '').trim();
        if (!clean || !LATIN_LETTER.test(clean)) return false;
        if (/[A-Za-z0-9]\s*$/.test(prevText || '')) return false;
        if (/:\s*$/.test(clean) && /^\s*[0-9\u06F0-\u06F9]/.test(nextText || '')) return true;
        if (/^\s*:\s*[0-9\u06F0-\u06F9]/.test(nextText || '')) return true;
        if (!/^\s*[A-Za-z0-9]/.test(nextText || '') && (/^\s*،/.test(nextText || '') || /،\s*$/.test(prevText || ''))) return true;
        return false;
    }

    function getProseLines(el, splitNewlines) {
        if (!el.childNodes || el.childNodes.length === 0) {
            const raw = el.textContent || '';
            return splitNewlines ? raw.split(/\r?\n/) : [raw];
        }
        const lines = [''];
        const isLi = (el.tagName || '').toUpperCase() === 'LI';
        const pushText = (val) => {
            if (splitNewlines) {
                const parts = val.split(/\r?\n/);
                lines[lines.length - 1] += parts[0];
                for (let j = 1; j < parts.length; j++) lines.push(parts[j]);
            } else {
                lines[lines.length - 1] += val;
            }
        };
        const walkLines = (node, skipLists) => {
            if (!node || !node.childNodes) return;
            for (let i = 0; i < node.childNodes.length; i++) {
                const c = node.childNodes[i];
                if (c.nodeType === 3) {
                    pushText(c.nodeValue || '');
                } else if (c.nodeType === 1) {
                    if ((c.tagName || '').toUpperCase() === 'BR') {
                        lines.push('');
                    } else if (!isSkippedNode(c, skipLists)) {
                        if ((!c.childNodes || c.childNodes.length === 0) && c.textContent) {
                            pushText(c.textContent);
                        } else {
                            walkLines(c, false);
                        }
                    }
                }
            }
        };
        walkLines(el, isLi);
        return lines;
    }

    function isPrewrapElement(el) {
        if (!el) return false;
        if (typeof el.className === 'string' && PREWRAP_CLASS_RE.test(el.className)) return true;
        const tag = (el.tagName || '').toUpperCase();
        if (el.getAttribute && el.getAttribute('data-testid') === 'user-input-step') return true;
        if (typeof el.closest === 'function' && el.closest('[data-testid="user-input-step"]') && (tag === 'DIV' || tag === 'SPAN')) return true;
        if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
            const ws = window.getComputedStyle(el)?.whiteSpace;
            if (ws === 'pre' || ws === 'pre-wrap' || ws === 'pre-line' || ws === 'break-spaces') return true;
        }
        return false;
    }

    function isEditable(el) {
        if (!el) return false;
        if (el.isContentEditable) return true;
        return typeof el.closest === 'function' && Boolean(el.closest(EDITABLE_SELECTOR));
    }

    function detectLinesDir(lines) {
        let resolved = null;
        for (let i = 0; i < lines.length; i++) {
            const d = textDir(lines[i]);
            if (d == null || d === 'auto') continue;
            if (resolved === null) resolved = d;
            else if (resolved !== d) return 'auto';
        }
        return resolved || 'auto';
    }

    function getInputLines(el) {
        if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
            return (el.value || '').split(/\r?\n/);
        }
        if (el.childNodes && el.childNodes.length > 0 && typeof el.querySelector === 'function' && el.querySelector('br')) {
            const lines = [''];
            const walkInput = (node) => {
                if (!node || !node.childNodes) return;
                for (let i = 0; i < node.childNodes.length; i++) {
                    const c = node.childNodes[i];
                    if (c.nodeType === 3) {
                        const parts = (c.nodeValue || '').split(/\r?\n/);
                        lines[lines.length - 1] += parts[0];
                        for (let j = 1; j < parts.length; j++) lines.push(parts[j]);
                    } else if (c.nodeType === 1) {
                        if ((c.tagName || '').toUpperCase() === 'BR') {
                            lines.push('');
                        } else {
                            walkInput(c);
                        }
                    }
                }
            };
            walkInput(el);
            return lines;
        }
        return (el.textContent || '').split(/\r?\n/);
    }

    function clearInlineTokens() {
        document.querySelectorAll('bdi[data-rtl-wrap]').forEach(bdi => {
            const owner = OWNER_OF.get(bdi);
            if (owner) {
                unwrapTextNode(owner, false);
            } else if (bdi.parentNode && typeof bdi.parentNode.removeChild === 'function') {
                bdi.parentNode.removeChild(bdi);
            }
        });
        document.querySelectorAll('[data-rtl-dir], [data-rtl-isolate]').forEach(el => {
            if (el.hasAttribute('data-rtl-dir')) {
                el.removeAttribute('dir');
                el.removeAttribute('data-rtl-dir');
            }
            if (el.hasAttribute('data-rtl-isolate')) {
                el.removeAttribute('data-rtl-isolate');
            }
        });
    }

    function updateInlineTokens(el, isRtlBlock) {
        if (!el || typeof el.querySelectorAll !== 'function') return;
        el.querySelectorAll('strong, b, em, a').forEach(inline => {
            if (isEditable(inline)) return;
            if (typeof inline.closest === 'function' && inline.closest('pre, code, .katex, mjx-container, math')) return;
            if (inline.hasAttribute('dir') && !inline.hasAttribute('data-rtl-dir')) return;

            const nearestDirEl = typeof inline.closest === 'function' ? inline.closest(BLOCK_DIR_SELECTOR) : null;
            const effectiveRtl = nearestDirEl ? nearestDirEl.getAttribute('dir') === 'rtl' : isRtlBlock;
            const prevText = getAdjacentText(inline, -1);
            const nextText = getAdjacentText(inline, 1);
            if (effectiveRtl && isInlineLtrToken(inline.textContent, prevText, nextText)) {
                setDir(inline, 'ltr');
                inline.setAttribute('data-rtl-dir', 'ltr');
                if (inline.hasAttribute('data-rtl-isolate')) inline.removeAttribute('data-rtl-isolate');
            } else {
                if (inline.hasAttribute('data-rtl-dir')) {
                    inline.removeAttribute('dir');
                    inline.removeAttribute('data-rtl-dir');
                }
                if (effectiveRtl && needsInlineIsolate(inline.textContent, prevText, nextText)) {
                    if (inline.getAttribute('data-rtl-isolate') !== 'true') inline.setAttribute('data-rtl-isolate', 'true');
                } else if (inline.hasAttribute('data-rtl-isolate')) {
                    inline.removeAttribute('data-rtl-isolate');
                }
            }
        });
        updatePlainTextTokens(el, isRtlBlock);
    }

    function css() {
        const font = chrome.runtime.getURL('Vazirmatn-Variable.woff2');
        style.textContent = isRTL ? `
            @font-face {
                font-family: 'PersianOnlyFont';
                src: local('Vazirmatn'), url('${font}') format('woff2');
                font-weight: 100 900;
                unicode-range: U+0600-06FF, U+0750-077F, U+08A0-08FF, U+FB50-FDFF, U+FE70-FEFF;
            }
            ${BLOCKS}, ${INPUTS} {
                font-family: 'PersianOnlyFont', ui-sans-serif, system-ui, sans-serif !important;
                unicode-bidi: plaintext;
                text-align: start;
            }
            p[dir="rtl"], li[dir="rtl"], blockquote[dir="rtl"], ul[dir="rtl"], ol[dir="rtl"],
            h1[dir="rtl"], h2[dir="rtl"], h3[dir="rtl"], h4[dir="rtl"], h5[dir="rtl"], h6[dir="rtl"],
            .leading-relaxed > [dir="rtl"],
            [data-testid="user-input-step"][dir="rtl"],
            [data-testid="user-input-step"] > [dir="rtl"],
            label[for^="ask-opt-"][dir="rtl"],
            [contenteditable="true"] p[dir="rtl"] {
                direction: rtl;
                text-align: right;
                unicode-bidi: isolate;
            }
            p[dir="ltr"], li[dir="ltr"], blockquote[dir="ltr"], ul[dir="ltr"], ol[dir="ltr"],
            h1[dir="ltr"], h2[dir="ltr"], h3[dir="ltr"], h4[dir="ltr"], h5[dir="ltr"], h6[dir="ltr"],
            .leading-relaxed > [dir="ltr"],
            [data-testid="user-input-step"][dir="ltr"],
            [data-testid="user-input-step"] > [dir="ltr"],
            label[for^="ask-opt-"][dir="ltr"],
            [contenteditable="true"] p[dir="ltr"] {
                direction: ltr;
                text-align: left;
                unicode-bidi: isolate;
            }
            [dir="rtl"] [data-rtl-isolate="true"] {
                unicode-bidi: isolate;
            }
            [dir="rtl"] [dir="ltr"] {
                direction: ltr;
                unicode-bidi: isolate;
            }
            [contenteditable="true"] [contenteditable="false"],
            [contenteditable="true"] [data-lexical-decorator="true"] {
                direction: ltr !important;
                text-align: left !important;
                unicode-bidi: isolate !important;
                display: inline-flex !important;
            }
            pre:not([dir="rtl"]), code:not([dir="rtl"]),
            pre:not([dir="rtl"]) *, code:not([dir="rtl"]) * {
                direction: ltr !important;
                text-align: left !important;
                unicode-bidi: isolate !important;
            }
            pre[dir="rtl"] .code-block,
            pre[dir="rtl"] .code-block *,
            pre[dir="rtl"] .code-line,
            pre[dir="rtl"] .code-line *,
            pre[dir="rtl"] .line-content,
            pre[dir="rtl"] .line-content *,
            pre[dir="rtl"] code,
            pre[dir="rtl"] code *,
            code[dir="rtl"],
            code[dir="rtl"] * {
                direction: rtl !important;
                text-align: right !important;
                unicode-bidi: isolate !important;
            }
            .md-table-host {
                direction: ltr !important;
                text-align: start !important;
            }
            .md-table-bleed .md-table-host[data-width-mode='column'],
            .md-table-bleed .md-table-host[data-width-mode='column']:dir(rtl) {
                margin-inline-start: 50% !important;
                margin-left: 50% !important;
                margin-right: 0 !important;
                transform: translateX(min(-50%, calc(50cqw - var(--md-table-end-reserve, 0px) - 100%))) !important;
            }
            .md-table-bleed .md-table-host[data-width-mode='full'],
            .md-table-bleed .md-table-host[data-width-mode='full']:dir(rtl) {
                margin-inline-start: calc((100% - 100cqw) / 2 + var(--md-table-bleed-inset, 0px) + var(--md-table-bleed-skew, 0px)) !important;
                margin-left: calc((100% - 100cqw) / 2 + var(--md-table-bleed-inset, 0px) + var(--md-table-bleed-skew, 0px)) !important;
                margin-right: 0 !important;
            }
            table[dir="rtl"], .md-table-host table[dir="rtl"] {
                direction: rtl !important;
                text-align: right !important;
                unicode-bidi: isolate !important;
            }
            table[dir="rtl"] th, table[dir="rtl"] td, .md-table-host table[dir="rtl"] th, .md-table-host table[dir="rtl"] td {
                text-align: right !important;
                unicode-bidi: isolate !important;
            }
            table[dir="ltr"] th, table[dir="ltr"] td, .md-table-host table[dir="ltr"] th, .md-table-host table[dir="ltr"] td {
                text-align: left !important;
                unicode-bidi: isolate !important;
            }
            .katex, .katex *, .katex-display, .katex-display *, .katex-html, .katex-html *,
            mjx-container, mjx-container *, math, math *, .math, .math *,
            .math-inline, .math-block, span[class*="katex"], div[class*="katex"] {
                direction: ltr !important;
                unicode-bidi: isolate !important;
            }
            .katex, .math-inline, math {
                text-align: left !important;
            }
            .katex:not(.katex-display *) {
                display: inline-block !important;
                max-width: 100% !important;
                overflow-x: auto !important;
                overflow-y: hidden !important;
                vertical-align: middle !important;
            }
            .katex-display, .math-block, mjx-container[display="true"] {
                display: block !important;
                text-align: center !important;
                direction: ltr !important;
                unicode-bidi: isolate !important;
                max-width: 100% !important;
                overflow-x: auto !important;
                overflow-y: hidden !important;
                box-sizing: border-box !important;
                padding: 4px 0 !important;
            }
            .katex-display > .katex {
                display: inline-block !important;
                text-align: initial !important;
                max-width: none !important;
            }
            .katex-display::-webkit-scrollbar,
            .katex::-webkit-scrollbar,
            .math-block::-webkit-scrollbar,
            mjx-container::-webkit-scrollbar {
                height: 6px !important;
            }
            .katex-display::-webkit-scrollbar-thumb,
            .katex::-webkit-scrollbar-thumb,
            .math-block::-webkit-scrollbar-thumb,
            mjx-container::-webkit-scrollbar-thumb {
                background: rgba(255, 255, 255, 0.25) !important;
                border-radius: 3px !important;
            }
            .katex-display::-webkit-scrollbar-thumb:hover,
            .katex::-webkit-scrollbar-thumb:hover,
            .math-block::-webkit-scrollbar-thumb:hover,
            mjx-container::-webkit-scrollbar-thumb:hover {
                background: rgba(255, 255, 255, 0.45) !important;
            }
            .katex-display::-webkit-scrollbar-track,
            .katex::-webkit-scrollbar-track,
            .math-block::-webkit-scrollbar-track,
            mjx-container::-webkit-scrollbar-track {
                background: transparent !important;
            }
        ` : `
            ${BLOCKS}, ${INPUTS} {
                direction: ltr !important;
                text-align: left !important;
                unicode-bidi: normal !important;
            }
        `;
    }

    function updateDir() {
        if (!isRTL) clearInlineTokens();
        document.querySelectorAll(INPUTS).forEach(el => {
            const lines = getInputLines(el);
            const raw = el.tagName === 'TEXTAREA' ? el.value : el.textContent;
            const clean = (raw || '').replace(/[\u200B-\u200F\uFEFF]/g, '').trim();
            if (!isRTL || !clean) return setDir(el, null);
            if (lines.length > 1) {
                setDir(el, detectLinesDir(lines));
            } else {
                setDir(el, textDir(clean) === 'rtl' ? 'rtl' : 'ltr');
            }
        });
        document.querySelectorAll(BLOCKS).forEach(el => {
            if (isEditable(el)) return;
            if (el.tagName === 'PRE') {
                const langEl = el.querySelector ? el.querySelector('.font-sans, [class*="text-muted-foreground"], [data-language], code[class*="language-"]') : null;
                let lang = '';
                if (langEl) {
                    if (langEl.getAttribute && langEl.getAttribute('data-language')) {
                        lang = langEl.getAttribute('data-language');
                    } else if (langEl.className && typeof langEl.className === 'string' && langEl.className.includes('language-')) {
                        const m = langEl.className.match(/language-([a-z0-9_-]+)/i);
                        if (m) lang = m[1];
                    } else {
                        lang = (langEl.textContent || '').trim();
                    }
                }
                lang = (lang || '').toLowerCase();
                const isTextOrMd = !lang || ['markdown', 'md', 'text', 'txt', 'plaintext'].includes(lang);

                const contentEl = (el.querySelector ? el.querySelector('[data-testid="markdown-code-block-preview"] :is(p, li, h1, h2, h3, h4, h5, h6, blockquote), .code-block, code') : null) || el;
                const text = (contentEl.textContent || '').replace(/[\u200B-\u200F\uFEFF]/g, '').trim();
                if (isTextOrMd && isFirstStrongRtl(text)) {
                    setDir(el, isRTL ? 'rtl' : 'ltr');
                } else {
                    setDir(el, null);
                }
                return;
            }
            if (el.tagName === 'CODE') return;
            const isTableHost = (typeof el.className === 'string' && el.className.includes('md-table-host')) || (typeof el.closest === 'function' && el.closest('.md-table-host'));
            if (isTableHost) {
                if (el.hasAttribute('dir')) el.removeAttribute('dir');
                return;
            }
            const prose = getProseText(el);
            let dir = 'ltr';
            if (isRTL) {
                const hasBr = el.childNodes && el.childNodes.length > 0 && typeof el.querySelector === 'function' && Boolean(el.querySelector('br'));
                const isPrewrap = isPrewrapElement(el);
                if (hasBr || (isPrewrap && /\r?\n/.test(prose))) {
                    const lines = getProseLines(el, isPrewrap);
                    dir = lines.some(l => l.replace(ZERO_WIDTH, '').trim()) ? detectLinesDir(lines) : textDir(prose);
                } else {
                    dir = textDir(prose);
                }
            }
            setDir(el, dir);
            if (isRTL && el.tagName !== 'UL' && el.tagName !== 'OL') {
                updateInlineTokens(el, dir === 'rtl');
            }
        });
        document.querySelectorAll('.md-table-host table, .md-table-frame table, table').forEach(table => {
            if (isEditable(table)) return;
            const dir = isRTL ? textDir(getProseText(table)) : 'ltr';
            setDir(table, dir);
            if (isRTL) updateInlineTokens(table, dir === 'rtl');
        });
    }

    function toggle() {
        isRTL = !isRTL;
        chrome.storage.local.set({ rtl: isRTL });
        const btn = document.getElementById('antigravity-rtl-float-btn');
        if (btn) btn.textContent = isRTL ? 'RTL' : 'LTR';
        css();
        updateDir();
    }

    function placeButton() {
        let btn = document.getElementById('antigravity-rtl-float-btn');
        if (!btn) {
            btn = document.createElement('button');
            btn.id = 'antigravity-rtl-float-btn';
            btn.type = 'button';
            btn.title = 'Antigravity RTL (Alt+R)';
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                toggle();
            });
        }
        btn.textContent = isRTL ? 'RTL' : 'LTR';
        const cluster = document.querySelector('[data-testid="titlebar-more-actions"]')?.parentElement;
        if (cluster) {
            btn.style.cssText = 'cursor:pointer;border:1px solid var(--border, rgba(255,255,255,.15));background:transparent;color:inherit;border-radius:6px;height:28px;padding:0 8px;font:500 13px/1 ui-sans-serif,system-ui,sans-serif;margin-inline-end:6px;';
            if (cluster.firstChild !== btn) cluster.prepend(btn);
        } else if (document.body && btn.parentElement !== document.body) {
            btn.style.cssText = 'position:fixed;top:12px;right:12px;z-index:2147483646;cursor:pointer;border:1px solid rgba(255,255,255,.2);background:#18181b;color:#f4f4f5;border-radius:8px;height:28px;padding:0 10px;font:600 12px/1 ui-sans-serif,system-ui,sans-serif;';
            document.body.appendChild(btn);
        }
    }

    function start() {
        css();
        placeButton();
        updateDir();
        document.addEventListener('keydown', (e) => {
            // Cmd/Ctrl excluded so Cmd+Alt+R and AltGr+R keep their own meaning.
            if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyR') {
                e.preventDefault();
                toggle();
            }
        });
        let timer = null;
        const schedule = () => {
            if (timer) return;
            timer = setTimeout(() => {
                timer = null;
                updateDir();
                placeButton();
            }, 400);
        };
        document.body.addEventListener('input', schedule, { capture: true });
        const observer = new MutationObserver((mutations) => {
            let external = false;
            for (let i = 0; i < mutations.length; i++) {
                const m = mutations[i];
                if (m.type === 'characterData') {
                    const t = m.target;
                    if (RECENT_RESTORE.has(t)) {
                        const expected = RECENT_RESTORE.get(t);
                        RECENT_RESTORE.delete(t);
                        if (t.nodeValue === expected) continue;
                    }
                    const rec = WRAPPED_TEXT.get(t);
                    if (rec) {
                        if (t.nodeValue === rec.prefix) continue;
                        unwrapTextNode(t, true);
                        external = true;
                        continue;
                    }
                    const p = t && t.parentElement;
                    if (!p || !p.closest || !p.closest('[id^="antigravity-rtl"]')) external = true;
                    continue;
                }
                const removed = m.removedNodes || [];
                for (let j = 0; j < removed.length; j++) {
                    const rem = removed[j];
                    if (REMOVED_BY_US.has(rem)) {
                        REMOVED_BY_US.delete(rem);
                        continue;
                    }
                    if (WRAPPED_TEXT.has(rem)) {
                        unwrapTextNode(rem, true);
                        external = true;
                    }
                }
                const added = m.addedNodes || [];
                for (let j = 0; j < added.length; j++) {
                    const node = added[j];
                    if (OWNER_OF.has(node)) continue;
                    if (!node.id || !node.id.startsWith('antigravity-rtl')) external = true;
                }
            }
            if (external) schedule();
        });
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    }

    chrome.storage.local.get('rtl', (stored) => {
        if (stored && typeof stored.rtl === 'boolean') isRTL = stored.rtl;
        start();
    });
})();
