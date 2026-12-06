(function() {
	/** How a box changed from `before` to `after`, or `undefined` when it held within THRESHOLD on every side. */
	function delta(before, after) {
		const change = {
			dx: after.x - before.x,
			dy: after.y - before.y,
			dw: after.width - before.width,
			dh: after.height - before.height
		};
		return Object.values(change).some((value) => Math.abs(value) >= .5) ? change : void 0;
	}
	/** Compares two frames' boxes by element, named by `name`: an element in only one of them has appeared or gone, which is not a move. */
	function moves(before, after, frame, atMs, name) {
		const found = [];
		for (const [element, box] of after) {
			const was = before.get(element);
			const change = was && delta(was, box);
			if (change) found.push({
				element: name(element),
				frame,
				atMs,
				...change
			});
		}
		return found;
	}
	//#endregion
	//#region feel/layout-stability.ts
	var BOX_THRESHOLD_PX = .5;
	var CAPSULE_OVERFLOW_THRESHOLD_PX = 1;
	var FOCUS_CUT_THRESHOLD_PX = .5;
	var GEOMETRY_PROPERTIES = /* @__PURE__ */ new Set([
		"blockSize",
		"bottom",
		"columnGap",
		"flex",
		"flexBasis",
		"gap",
		"gridTemplateColumns",
		"gridTemplateRows",
		"height",
		"inlineSize",
		"inset",
		"insetBlock",
		"insetInline",
		"left",
		"margin",
		"marginBottom",
		"marginLeft",
		"marginRight",
		"marginTop",
		"maxHeight",
		"maxWidth",
		"minHeight",
		"minWidth",
		"padding",
		"paddingBottom",
		"paddingLeft",
		"paddingRight",
		"paddingTop",
		"right",
		"rotate",
		"scale",
		"top",
		"transform",
		"translate",
		"width"
	]);
	var MEASURES = {
		bootGeometryJumps: 0,
		panelToggleGeometryJumps: 0,
		splitContainerMotion: 0,
		splitContentMotion: 0,
		capsuleOverflows: 0,
		restingOffPixelElements: 0,
		subpixelShifts: 0,
		focusRingDrops: 0
	};
	function describe(element) {
		const parts = [];
		for (let node = element; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
			const ouro = node.getAttribute("data-ouro");
			const part = node.getAttribute("data-ouro-part");
			const id = node.id ? `#${node.id}` : "";
			const index = node.parentElement ? [...node.parentElement.children].indexOf(node) : 0;
			parts.unshift(`${node.tagName.toLowerCase()}${id}${ouro ? `[${ouro}${part ? `:${part}` : ""}]` : ""}:${index}`);
		}
		return parts.join(">");
	}
	function radiusPx(value) {
		return Math.max(0, ...value.split(/[ /]+/).map((part) => Number.parseFloat(part) || 0));
	}
	function alpha(color) {
		if (color === "transparent") return 0;
		const slash = /\/\s*([\d.]+)(%?)\s*\)$/.exec(color);
		if (slash) return Number(slash[1]) / (slash[2] ? 100 : 1);
		const rgba = /^rgba\(\s*[^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/.exec(color);
		return rgba ? Number(rgba[1]) : 1;
	}
	function shadowRings(value) {
		if (value === "none") return [];
		const layers = [];
		let depth = 0;
		let from = 0;
		for (let i = 0; i < value.length; i++) if (value[i] === "(") depth += 1;
		else if (value[i] === ")") depth -= 1;
		else if (value[i] === "," && depth === 0) {
			layers.push(value.slice(from, i));
			from = i + 1;
		}
		layers.push(value.slice(from));
		const spreads = [];
		for (const layer of layers) {
			if (/\binset\b/.test(layer) || alpha(layer.replace(/-?[\d.]+px/g, "").trim()) === 0) continue;
			const [x = 0, y = 0, blur = 0, spread = 0] = [...layer.matchAll(/(-?[\d.]+)px/g)].map((match) => Number(match[1]));
			if (x === 0 && y === 0 && blur === 0 && spread > 0) spreads.push(spread);
		}
		return spreads;
	}
	/** The edges a person can see at the element's own box: a border, a hairline ring, an outline or a line of text. */
	function visibleEdges(element, style, box) {
		const edges = /* @__PURE__ */ new Map();
		const solid = (side) => {
			const lineStyle = style[`border${side}Style`];
			return parseFloat(style[`border${side}Width`]) > 0 && lineStyle !== "none" && lineStyle !== "hidden" && alpha(style[`border${side}Color`]) > 0;
		};
		if (solid("Top")) edges.set("top-border", box.y);
		if (solid("Bottom")) edges.set("bottom-border", box.y + box.height);
		const [spread] = shadowRings(style.boxShadow).sort((a, b) => b - a);
		if (spread !== void 0) {
			edges.set("top-ring", box.y - spread);
			edges.set("bottom-ring", box.y + box.height + spread);
		}
		const outline = parseFloat(style.outlineWidth);
		if (outline > 0 && style.outlineStyle !== "none" && alpha(style.outlineColor) > 0) {
			const reach = outline + (parseFloat(style.outlineOffset) || 0);
			edges.set("top-outline", box.y - reach);
			edges.set("bottom-outline", box.y + box.height + reach);
		}
		const leading = parseFloat(style.lineHeight);
		if (alpha(style.color) > 0 && leading > 0) {
			const content = box.y + (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.paddingTop) || 0);
			let line = 0;
			for (const node of element.childNodes) {
				if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
				const range = document.createRange();
				range.selectNodeContents(node);
				const tops = /* @__PURE__ */ new Set();
				for (const rect of range.getClientRects()) if (rect.width > 0 && rect.height > 0) tops.add(Math.round((rect.top - content) / leading));
				for (const index of [...tops].sort((a, b) => a - b)) edges.set(`text-baseline-${line++}`, content + index * leading);
			}
		}
		return edges;
	}
	function hasInk(element, style, edges) {
		if (edges.size > 0 || alpha(style.backgroundColor) > 0 || style.backgroundImage !== "none") return true;
		return element.matches("img, svg, canvas, video, picture, input, textarea, select, progress, meter");
	}
	/** A computed length in px: px, a percentage of `basis`, or calc(), min() and max() of them. NaN for anything else (em, var()). */
	function lengthPx(value, basis) {
		const tokens = [];
		const pattern = /\s*(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:px|%)?|calc\(|min\(|max\(|[()+\-*/,])/iy;
		for (let at = 0; at < value.trim().length;) {
			pattern.lastIndex = at;
			const match = pattern.exec(value.trim());
			if (!match) return NaN;
			tokens.push(match[1].toLowerCase());
			at = pattern.lastIndex;
		}
		let i = 0;
		const sum = () => {
			let total = product();
			while (tokens[i] === "+" || tokens[i] === "-") total = tokens[i++] === "+" ? total + product() : total - product();
			return total;
		};
		const product = () => {
			let total = factor();
			while (tokens[i] === "*" || tokens[i] === "/") total = tokens[i++] === "*" ? total * factor() : total / factor();
			return total;
		};
		const factor = () => {
			const token = tokens[i++];
			if (token === void 0) return NaN;
			if (token === "-") return -factor();
			if (token === "(" || token === "calc(") {
				const inner = sum();
				return tokens[i++] === ")" ? inner : NaN;
			}
			if (token === "min(" || token === "max(") {
				const values = [sum()];
				while (tokens[i] === ",") {
					i += 1;
					values.push(sum());
				}
				if (tokens[i++] !== ")") return NaN;
				return token === "min(" ? Math.min(...values) : Math.max(...values);
			}
			const number = Number.parseFloat(token);
			if (Number.isNaN(number)) return NaN;
			return token.endsWith("%") ? basis * number / 100 : number;
		};
		const result = sum();
		return i === tokens.length ? result : NaN;
	}
	/** Splits at `separator` outside parentheses. */
	function splitTop(value, separator) {
		const parts = [];
		let depth = 0;
		let from = 0;
		for (let i = 0; i < value.length; i++) if (value[i] === "(") depth += 1;
		else if (value[i] === ")") depth -= 1;
		else if (depth === 0 && separator.test(value[i])) {
			parts.push(value.slice(from, i));
			from = i + 1;
		}
		parts.push(value.slice(from));
		return parts.map((part) => part.trim()).filter(Boolean);
	}
	function intersect(a, b) {
		const x = Math.max(a.x, b.x);
		const y = Math.max(a.y, b.y);
		const right = Math.min(a.x + a.width, b.x + b.width);
		const bottom = Math.min(a.y + a.height, b.y + b.height);
		return right > x && bottom > y ? {
			x,
			y,
			width: right - x,
			height: bottom - y
		} : null;
	}
	var BOX_KEYWORDS = /(?:^|\s)(border-box|padding-box|content-box|margin-box|fill-box|stroke-box|view-box)(?=\s|$)/;
	/**
	* The box an element's `clip-path` leaves, in viewport px: an `inset()` exactly, a `polygon()` by its bounding box. Null for
	* no clip; undefined for a shape this cannot read (circle(), ellipse(), path(), shape(), url()), which therefore cuts nothing.
	*/
	function clipPathBox(style, rect) {
		const value = style.clipPath;
		if (!value || value === "none") return null;
		const keyword = BOX_KEYWORDS.exec(value)?.[1] ?? "border-box";
		const shape = /^(inset|polygon)\((.*)\)$/s.exec(value.replace(BOX_KEYWORDS, " ").trim());
		const px = (name) => Number.parseFloat(style.getPropertyValue(name)) || 0;
		const [top, right, bottom, left] = keyword === "padding-box" ? [
			px("border-top-width"),
			px("border-right-width"),
			px("border-bottom-width"),
			px("border-left-width")
		] : keyword === "content-box" ? [
			"top",
			"right",
			"bottom",
			"left"
		].map((side) => px(`border-${side}-width`) + px(`padding-${side}`)) : keyword === "margin-box" ? [
			"top",
			"right",
			"bottom",
			"left"
		].map((side) => -px(`margin-${side}`)) : [
			0,
			0,
			0,
			0
		];
		const reference = {
			x: rect.x + left,
			y: rect.y + top,
			width: rect.width - left - right,
			height: rect.height - top - bottom
		};
		if (!shape) return void 0;
		if (shape[1] === "inset") {
			const [t, r = t, b = t, l = r] = splitTop(shape[2].split(/\sround\s/)[0], /\s/);
			const cut = [
				lengthPx(t, reference.height),
				lengthPx(r, reference.width),
				lengthPx(b, reference.height),
				lengthPx(l, reference.width)
			];
			if (cut.some(Number.isNaN)) return void 0;
			return {
				x: reference.x + cut[3],
				y: reference.y + cut[0],
				width: reference.width - cut[1] - cut[3],
				height: reference.height - cut[0] - cut[2]
			};
		}
		const points = splitTop(shape[2], /,/).filter((point) => !/^(nonzero|evenodd)$/.test(point));
		const xs = [];
		const ys = [];
		for (const point of points) {
			const [x, y] = splitTop(point, /\s/);
			xs.push(lengthPx(x ?? "", reference.width));
			ys.push(lengthPx(y ?? "", reference.height));
		}
		if (xs.length === 0 || [...xs, ...ys].some(Number.isNaN)) return void 0;
		return {
			x: reference.x + Math.min(...xs),
			y: reference.y + Math.min(...ys),
			width: Math.max(...xs) - Math.min(...xs),
			height: Math.max(...ys) - Math.min(...ys)
		};
	}
	/**
	* The boxes that clip what an element paints, outline included: its own and every ancestor's `clip-path`, and the padding box
	* of each ancestor on its containing-block chain whose overflow on an axis is not `visible` or that contains paint.
	*/
	function clipsOf(element) {
		const clips = [];
		const own = getComputedStyle(element);
		const ownClip = clipPathBox(own, element.getBoundingClientRect());
		if (ownClip) clips.push(ownClip);
		let position = own.position;
		for (let around = element.parentElement; around && around !== document.body && around !== document.documentElement; around = around.parentElement) {
			const style = getComputedStyle(around);
			const rect = around.getBoundingClientRect();
			const clip = clipPathBox(style, rect);
			if (clip) clips.push(clip);
			const holdsFixed = [
				style.transform,
				style.translate,
				style.rotate,
				style.scale,
				style.perspective,
				style.filter,
				style.backdropFilter
			].some((value) => Boolean(value) && value !== "none") || /paint|layout|strict|content/.test(style.contain) || /transform|perspective|filter/.test(style.willChange);
			if (!(position === "fixed" ? holdsFixed : position === "absolute" ? holdsFixed || style.position !== "static" : true)) continue;
			position = style.position;
			const paint = /paint|strict|content/.test(style.contain);
			const clipX = paint || style.overflowX !== "visible";
			const clipY = paint || style.overflowY !== "visible";
			if (!clipX && !clipY) continue;
			const border = (side) => Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0;
			clips.push({
				x: clipX ? rect.x + border("left") : -Infinity,
				y: clipY ? rect.y + border("top") : -Infinity,
				width: clipX ? rect.width - border("left") - border("right") : Infinity,
				height: clipY ? rect.height - border("top") - border("bottom") : Infinity
			});
		}
		return clips;
	}
	function shown(box, clips) {
		let left = box;
		for (const clip of clips) left = left && intersect(left, clip);
		return left;
	}
	function grow(rect, by) {
		return {
			x: rect.x - by,
			y: rect.y - by,
			width: rect.width + 2 * by,
			height: rect.height + 2 * by
		};
	}
	function drawsOutline(style) {
		return style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0 && alpha(style.outlineColor) > 0;
	}
	function outlineReach(style) {
		return Number.parseFloat(style.outlineWidth) + (Number.parseFloat(style.outlineOffset) || 0);
	}
	var SIDE_NAMES = {
		top: "Top",
		right: "Right",
		bottom: "Bottom",
		left: "Left"
	};
	function drawsBorder(style, side) {
		const name = SIDE_NAMES[side];
		const lineStyle = style[`border${name}Style`];
		return Number.parseFloat(style[`border${name}Width`]) > 0 && lineStyle !== "none" && lineStyle !== "hidden" && alpha(style[`border${name}Color`]) > 0;
	}
	/** Ouro's field cue: after a press, a field marks focus with its border in the ring colour (ouro-base's keyboard-only focus rings). */
	function isFieldCue(element, style) {
		return element.matches(".ouro-field-cue[data-ouro-pressed-within]") && [
			"top",
			"right",
			"bottom",
			"left"
		].some((side) => drawsBorder(style, side));
	}
	function cuts(box, visible) {
		if (!visible) return [
			["top", box.height],
			["right", box.width],
			["bottom", box.height],
			["left", box.width]
		];
		return [
			["top", visible.y - box.y],
			["right", box.x + box.width - (visible.x + visible.width)],
			["bottom", box.y + box.height - (visible.y + visible.height)],
			["left", visible.x - box.x]
		];
	}
	/**
	* Whether another element draws the indicator along a cut side: the same outline colour (or, for a field cue, that side's
	* border colour), its own edge on that side, after its own clips, at the clipped edge or no further out than its outline
	* reaches, and spanning the visible edge. This is how a component keeps a ring whole over a clip (Composer's ring layer).
	*/
	function redrawn(indicator, side) {
		const { owner, kind, visible } = indicator;
		if (!visible) return false;
		const ownerStyle = getComputedStyle(owner);
		const color = kind === "outline" ? ownerStyle.outlineColor : ownerStyle[`border${SIDE_NAMES[side]}Color`];
		const scope = owner.parentElement?.closest("[data-ouro]") ?? owner.parentElement;
		if (!scope) return false;
		for (const other of scope.querySelectorAll("*")) {
			if (other === owner) continue;
			const style = getComputedStyle(other);
			if (style.display === "none" || style.visibility !== "visible" || style.opacity === "0") continue;
			let reach = 0;
			if (kind === "outline") {
				if (!drawsOutline(style) || style.outlineColor !== color) continue;
				reach = Math.max(0, outlineReach(style));
			} else if (!drawsBorder(style, side) || style[`border${SIDE_NAMES[side]}Color`] !== color) continue;
			const edge = shown(grow(other.getBoundingClientRect(), kind === "outline" ? outlineReach(style) : 0), clipsOf(other));
			if (!edge) continue;
			const spansX = edge.x <= visible.x + 1 && edge.x + edge.width >= visible.x + visible.width - 1;
			const spansY = edge.y <= visible.y + 1 && edge.y + edge.height >= visible.y + visible.height - 1;
			const near = (at, to, outward) => outward * (to - at) >= -1 && outward * (to - at) <= reach + 1;
			if (side === "top" && spansX && near(edge.y, visible.y, 1)) return true;
			if (side === "bottom" && spansX && near(edge.y + edge.height, visible.y + visible.height, -1)) return true;
			if (side === "left" && spansY && near(edge.x, visible.x, 1)) return true;
			if (side === "right" && spansY && near(edge.x + edge.width, visible.x + visible.width, -1)) return true;
		}
		return false;
	}
	/**
	* The focused element and what draws its focus: its own outline (unless it is visually hidden, as a native input a
	* custom control wraps is), else the nearest element around it that draws an outline or is a pressed field cue.
	*/
	function focusSample() {
		let element = document.activeElement;
		while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
		if (!element || element === document.body || element === document.documentElement) return { element: null };
		const rect = element.getBoundingClientRect();
		const hidden = rect.width <= 1 && rect.height <= 1;
		for (let owner = element; owner && owner !== document.body && owner !== document.documentElement; owner = owner.parentElement) {
			const style = getComputedStyle(owner);
			const outline = drawsOutline(style) && !(owner === element && hidden);
			const cue = !outline && isFieldCue(owner, style);
			if (!outline && !cue) continue;
			const kind = outline ? "outline" : "field-cue";
			const box = grow(owner.getBoundingClientRect(), outline ? outlineReach(style) : 0);
			const visible = shown(box, clipsOf(owner));
			const stroke = outline ? Number.parseFloat(style.outlineWidth) : Math.max(...[
				"Top",
				"Right",
				"Bottom",
				"Left"
			].map((side) => Number.parseFloat(style[`border${side}Width`]) || 0));
			const indicator = {
				owner,
				kind,
				box,
				visible,
				stroke
			};
			for (const [side, px] of cuts(box, visible).sort((a, b) => b[1] - a[1])) {
				if (px <= FOCUS_CUT_THRESHOLD_PX) break;
				if (redrawn(indicator, side)) continue;
				indicator.cut = {
					side,
					px
				};
				break;
			}
			return {
				element,
				indicator
			};
		}
		return { element };
	}
	function snapshot() {
		const boxes = /* @__PURE__ */ new Map();
		const edges = /* @__PURE__ */ new Map();
		const inked = /* @__PURE__ */ new Set();
		const contexts = /* @__PURE__ */ new Map();
		function context(element, suppliedStyle) {
			const cached = contexts.get(element);
			if (cached) return cached;
			const style = suppliedStyle ?? getComputedStyle(element);
			const parent = element.parentElement ? context(element.parentElement) : void 0;
			const result = {
				transparent: style.opacity === "0" || parent?.transparent === true,
				transformed: [
					style.transform,
					style.translate,
					style.rotate,
					style.scale,
					style.perspective
				].some((value) => Boolean(value) && value !== "none") || parent?.transformed === true
			};
			contexts.set(element, result);
			return result;
		}
		const splitContainers = /* @__PURE__ */ new Map();
		const splitContent = /* @__PURE__ */ new Map();
		const capsules = /* @__PURE__ */ new Map();
		const animated = /* @__PURE__ */ new Set();
		const scroll = /* @__PURE__ */ new Map([[window, [window.scrollX, window.scrollY]]]);
		const continuous = /* @__PURE__ */ new Set();
		const resizableComposers = /* @__PURE__ */ new Set();
		const resizableEditors = /* @__PURE__ */ new Set();
		for (const composer of document.body.querySelectorAll("[data-ouro=\"composer\"]")) {
			if (!composer.querySelector("[data-ouro-part=\"resize-edge\"]")) continue;
			resizableComposers.add(composer);
			for (const editor of composer.querySelectorAll("textarea, [data-ouro-part=\"editor\"]")) resizableEditors.add(editor);
		}
		const active = document.getAnimations().filter((animation) => {
			if (animation.playState !== "running" && !animation.pending) return false;
			if (!(animation.effect instanceof KeyframeEffect)) return false;
			try {
				return animation.effect.getKeyframes().some((keyframe) => Object.keys(keyframe).some((property) => GEOMETRY_PROPERTIES.has(property)));
			} catch {
				return false;
			}
		});
		for (const animation of active) {
			const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
			if (target instanceof Element) {
				if (animation.effect?.getComputedTiming().iterations === Infinity) {
					continuous.add(target);
					continue;
				}
				animated.add(target);
				if (target.parentElement && target.parentElement !== document.body && target.parentElement !== document.documentElement) animated.add(target.parentElement);
				const componentRoot = target.closest("[data-ouro]");
				if (componentRoot) animated.add(componentRoot);
			}
		}
		for (const element of document.body.querySelectorAll("*")) {
			if (element.scrollLeft !== 0 || element.scrollTop !== 0) scroll.set(element, [element.scrollLeft, element.scrollTop]);
			if (element.tagName === "SCRIPT" || element.tagName === "STYLE") continue;
			if ([...continuous].some((target) => target === element || target.contains(element))) continue;
			const style = getComputedStyle(element);
			if (style.display === "none" || style.visibility === "hidden") continue;
			const { x, y, width, height } = element.getBoundingClientRect();
			if (width <= 0 || height <= 0) continue;
			if (width <= 1 && height <= 1 && style.position === "absolute" && style.overflowX === "hidden" && style.overflowY === "hidden" && (style.clip !== "auto" || style.clipPath !== "none")) continue;
			const box = {
				x,
				y,
				width,
				height
			};
			boxes.set(element, box);
			const ownContext = context(element, style);
			const parentContext = element.parentElement ? context(element.parentElement) : void 0;
			if (style.visibility === "visible" && !ownContext.transparent) {
				const own = visibleEdges(element, style, box);
				if (hasInk(element, style, own)) inked.add(element);
				if (!parentContext?.transformed && own.size > 0) edges.set(element, own);
			}
			if (element.matches("[data-ouro=\"resizable\"]") || resizableComposers.has(element)) splitContainers.set(element, box);
			if (element.matches("[data-ouro=\"resizable-panel\"]") || resizableEditors.has(element)) splitContent.set(element, box);
			const shortest = Math.min(width, height);
			const radius = Math.max(radiusPx(style.borderTopLeftRadius), radiusPx(style.borderTopRightRadius), radiusPx(style.borderBottomLeftRadius), radiusPx(style.borderBottomRightRadius));
			if (radius > 0 && radius >= shortest / 2 - BOX_THRESHOLD_PX) capsules.set(element, {
				box,
				overflowX: style.overflowX === "visible" ? 0 : Math.max(0, element.scrollWidth - element.clientWidth),
				overflowY: style.overflowY === "visible" ? 0 : Math.max(0, element.scrollHeight - element.clientHeight)
			});
		}
		return {
			boxes,
			edges,
			inked,
			splitContainers,
			splitContent,
			capsules,
			animated,
			scroll,
			focus: focusSample()
		};
	}
	function scrolled(before, after) {
		for (const element of /* @__PURE__ */ new Set([...before.scroll.keys(), ...after.scroll.keys()])) {
			const old = before.scroll.get(element) ?? [0, 0];
			const next = after.scroll.get(element) ?? [0, 0];
			if (old[0] !== next[0] || old[1] !== next[1]) return true;
		}
		return false;
	}
	function comparable(before, after, previous, sample) {
		if (!before || !previous || previous.animated.size > 0 || sample.animated.size > 0) return 0;
		return [...after.keys()].filter((element) => before.has(element)).length;
	}
	function createWatch(hooks) {
		const started = performance.now();
		const measures = { ...MEASURES };
		const unmeasured = {};
		const seenPhases = /* @__PURE__ */ new Set();
		const phaseFrames = {
			boot: 0,
			"panel-toggle": 0,
			split: 0
		};
		const suppressedFrames = {
			boot: 0,
			"panel-toggle": 0,
			split: 0
		};
		const observed = {
			boot: 0,
			panel: 0,
			container: 0,
			content: 0,
			capsule: 0,
			focus: 0
		};
		let capsuleSuppressedFrames = 0;
		const findings = /* @__PURE__ */ new Map();
		const elementIds = /* @__PURE__ */ new Map();
		const foundElements = /* @__PURE__ */ new Map();
		let phase = "boot";
		seenPhases.add(phase);
		let previous;
		let active = true;
		let inputSinceSample = false;
		let intended;
		let finishing = /* @__PURE__ */ new Set();
		let lastAnimated = /* @__PURE__ */ new Set();
		const precisionComparisons = {
			boot: 0,
			"panel-toggle": 0,
			split: 0
		};
		const restingEdges = {
			boot: 0,
			"panel-toggle": 0,
			split: 0
		};
		const inputEvents = [
			"pointerdown",
			"pointerup",
			"pointermove",
			"mousedown",
			"mouseup",
			"mousemove",
			"click",
			"keydown",
			"keyup",
			"wheel",
			"touchstart",
			"touchmove",
			"touchend",
			"input",
			"scroll"
		];
		const onInput = () => {
			inputSinceSample = true;
		};
		for (const event of inputEvents) window.addEventListener(event, onInput, true);
		let pressSinceSample = false;
		const pressEvents = [
			"pointerdown",
			"mousedown",
			"touchstart"
		];
		const onPress = () => {
			pressSinceSample = true;
		};
		for (const event of pressEvents) window.addEventListener(event, onPress, true);
		let frame = 0;
		let readyResolve;
		const ready = new Promise((resolve) => readyResolve = resolve);
		function record(finding, element) {
			if (!elementIds.has(element)) elementIds.set(element, elementIds.size);
			const key = `${finding.measure}\u0000${elementIds.get(element)}${finding.measure === "restingOffPixelElements" ? `\u0000${finding.measurement}` : ""}`;
			const old = findings.get(key);
			if (old === void 0 || finding.valuePx > old.valuePx) findings.set(key, finding);
			if (!foundElements.has(finding.measure)) foundElements.set(finding.measure, /* @__PURE__ */ new Set());
			foundElements.get(finding.measure).add(element);
		}
		function recordMoves(before, after, measure, atMs, wasAnimated, nowAnimated) {
			if (wasAnimated.size > 0 || nowAnimated.size > 0) return;
			const named = new Map([...after.keys()].map((element) => [describe(element), element]));
			const panelBefore = intended && before.get(intended);
			const panelAfter = intended && after.get(intended);
			const panelDh = panelBefore && panelAfter ? panelAfter.height - panelBefore.height : 0;
			const intendedReflow = (element, dy, dx, dw, dh) => {
				if (phase !== "panel-toggle" || intended === void 0) return false;
				if (intended.contains(element)) return true;
				if (element.contains(intended)) return Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(dw) < 1 && Math.abs(dh - panelDh) < 1;
				return Boolean(intended.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) && Math.abs(dx) < 1 && Math.abs(dw) < 1 && Math.abs(dh) < 1 && Math.abs(dy - panelDh) < 1;
			};
			for (const move of moves(before, after, frame, Math.round(atMs), describe)) {
				const element = named.get(move.element);
				if (!element || intendedReflow(element, move.dy, move.dx, move.dw, move.dh)) continue;
				const beforeBox = before.get(element);
				const afterBox = after.get(element);
				const valuePx = Math.max(Math.abs(move.dx), Math.abs(move.dy), Math.abs(move.dw), Math.abs(move.dh));
				record({
					measure,
					phase,
					element: move.element,
					measurement: "bounding-box",
					frame,
					atMs: Math.round(atMs),
					valuePx,
					before: beforeBox,
					after: afterBox
				}, element);
			}
		}
		function recordCapsules(sample, atMs) {
			if (sample.animated.size > 0) {
				capsuleSuppressedFrames += 1;
				return;
			}
			for (const [element, capsule] of sample.capsules) {
				observed.capsule += 1;
				const valuePx = Math.max(capsule.overflowX, capsule.overflowY);
				if (valuePx < CAPSULE_OVERFLOW_THRESHOLD_PX) continue;
				const measurement = capsule.overflowX >= capsule.overflowY ? "horizontal-overflow" : "vertical-overflow";
				record({
					measure: "capsuleOverflows",
					phase,
					element: describe(element),
					measurement,
					frame,
					atMs: Math.round(atMs),
					valuePx,
					after: capsule.box
				}, element);
			}
		}
		function recordFocus(sample, atMs) {
			const was = previous?.focus;
			const now = sample.focus;
			if (!now.element || was?.element !== now.element || !was.indicator && !now.indicator) return;
			observed.focus += 1;
			if (now.indicator?.cut) {
				const { owner, kind, box, visible, cut } = now.indicator;
				record({
					measure: "focusRingDrops",
					phase,
					element: describe(owner),
					measurement: `${kind}-cut-${cut.side}`,
					frame,
					atMs: Math.round(atMs),
					valuePx: cut.px,
					before: box,
					...visible ? { after: visible } : {}
				}, owner);
			} else if (was.indicator && !now.indicator && !pressSinceSample) {
				const { owner, kind, box, stroke } = was.indicator;
				record({
					measure: "focusRingDrops",
					phase,
					element: describe(owner),
					measurement: `${kind}-dropped`,
					frame,
					atMs: Math.round(atMs),
					valuePx: stroke,
					before: box
				}, owner);
			}
		}
		function update(sample, atMs) {
			frame += 1;
			phaseFrames[phase] += 1;
			if (sample.animated.size > 0) suppressedFrames[phase] += 1;
			if (previous && !inputSinceSample && !scrolled(previous, sample) && previous.animated.size === 0 && sample.animated.size === 0) {
				for (const [element, after] of sample.boxes) {
					const before = previous.boxes.get(element);
					if (!before || !previous.inked.has(element) || !sample.inked.has(element)) continue;
					if ([...finishing].some((target) => target === element || target.contains(element))) continue;
					precisionComparisons[phase] += 1;
					const changes = [
						after.x - before.x,
						after.y - before.y,
						after.width - before.width,
						after.height - before.height
					].map(Math.abs);
					const valuePx = Math.max(0, ...changes.filter((value) => value > 0 && value < 1));
					if (valuePx > 0) record({
						measure: "subpixelShifts",
						phase,
						element: describe(element),
						measurement: "bounding-box",
						frame,
						atMs: Math.round(atMs),
						valuePx,
						before,
						after
					}, element);
				}
				for (const [element, now] of sample.edges) {
					const was = previous.edges.get(element);
					const after = sample.boxes.get(element);
					if (!was || !after) continue;
					for (const [edge, position] of now) {
						if (was.get(edge) !== position) continue;
						restingEdges[phase] += 1;
						const dpr = window.devicePixelRatio;
						const physicalPosition = position * dpr;
						const distance = Math.abs(physicalPosition - Math.round(physicalPosition));
						if (distance < 1e-6) continue;
						record({
							measure: "restingOffPixelElements",
							phase,
							element: describe(element),
							measurement: `${edge}-off-physical-pixel`,
							frame,
							atMs: Math.round(atMs),
							valuePx: distance / dpr,
							after,
							devicePixelRatio: dpr,
							physicalPosition
						}, element);
					}
				}
			}
			finishing = lastAnimated;
			lastAnimated = sample.animated;
			inputSinceSample = false;
			if (phase === "boot") {
				observed.boot += comparable(previous?.boxes, sample.boxes, previous, sample);
				const painting = document.readyState !== "complete" || document.fonts?.status === "loading";
				if (previous && !painting && !scrolled(previous, sample)) recordMoves(previous.boxes, sample.boxes, "bootGeometryJumps", atMs, previous.animated, sample.animated);
			} else if (phase === "panel-toggle") {
				observed.panel += comparable(previous?.boxes, sample.boxes, previous, sample);
				if (previous && !scrolled(previous, sample)) recordMoves(previous.boxes, sample.boxes, "panelToggleGeometryJumps", atMs, previous.animated, sample.animated);
			} else {
				observed.container += comparable(previous?.splitContainers, sample.splitContainers, previous, sample);
				observed.content += comparable(previous?.splitContent, sample.splitContent, previous, sample);
				if (previous) {
					recordMoves(previous.splitContainers, sample.splitContainers, "splitContainerMotion", atMs, previous.animated, sample.animated);
					recordMoves(previous.splitContent, sample.splitContent, "splitContentMotion", atMs, previous.animated, sample.animated);
				}
			}
			recordCapsules(sample, atMs);
			recordFocus(sample, atMs);
			pressSinceSample = false;
			previous = sample;
		}
		function everyFrameSuppressed(name) {
			return phaseFrames[name] > 0 && suppressedFrames[name] === phaseFrames[name];
		}
		async function sampleLoop() {
			await hooks.painted();
			if (!active) {
				readyResolve();
				return;
			}
			update(hooks.quietly(snapshot), performance.now() - started);
			readyResolve();
			while (active) {
				await hooks.painted();
				if (!active) break;
				update(hooks.quietly(snapshot), performance.now() - started);
			}
		}
		sampleLoop();
		return {
			ready: () => ready,
			phase(name, scope) {
				phase = name;
				intended = scope ?? void 0;
				seenPhases.add(name);
				if (previous !== void 0) previous = hooks.quietly(snapshot);
			},
			stop() {
				active = false;
				for (const event of inputEvents) window.removeEventListener(event, onInput, true);
				for (const event of pressEvents) window.removeEventListener(event, onPress, true);
				if (precisionComparisons[phase] === 0) unmeasured.subpixelShifts = "no comparable frames in this phase without input, scrolling or finite geometry animation";
				if (restingEdges[phase] === 0) unmeasured.restingOffPixelElements = "no resting edges were measured in this phase without input, scrolling or finite geometry animation";
				for (const [measure, seen] of [
					["bootGeometryJumps", observed.boot],
					["panelToggleGeometryJumps", observed.panel],
					["splitContainerMotion", observed.container],
					["splitContentMotion", observed.content],
					["capsuleOverflows", observed.capsule],
					["focusRingDrops", observed.focus]
				]) if (measure === "bootGeometryJumps" && (seen === 0 || phaseFrames.boot < 2)) unmeasured[measure] = everyFrameSuppressed("boot") ? "all painted frames overlapped a finite geometry animation" : "no painted frames contained measurable elements";
				else if (measure === "panelToggleGeometryJumps" && (!seenPhases.has("panel-toggle") || phaseFrames["panel-toggle"] < 2 || seen === 0)) unmeasured[measure] = !seenPhases.has("panel-toggle") ? "the panel-toggle phase was not observed" : everyFrameSuppressed("panel-toggle") ? "all panel-toggle frames overlapped a finite geometry animation" : "no painted panel-toggle frames contained measurable elements";
				else if (measure === "splitContainerMotion" && (!seenPhases.has("split") || phaseFrames.split < 2 || seen === 0)) unmeasured[measure] = !seenPhases.has("split") ? "the split phase was not observed" : everyFrameSuppressed("split") ? "all split frames overlapped a finite geometry animation" : "no resizable split container was measured";
				else if (measure === "splitContentMotion" && (!seenPhases.has("split") || phaseFrames.split < 2 || seen === 0)) unmeasured[measure] = !seenPhases.has("split") ? "the split phase was not observed" : everyFrameSuppressed("split") ? "all split frames overlapped a finite geometry animation" : "no resizable panel content was measured";
				else if (measure === "capsuleOverflows" && seen === 0) unmeasured[measure] = capsuleSuppressedFrames > 0 ? "capsule samples overlapped finite geometry animations" : "no capsule-shaped element was measured";
				else if (measure === "focusRingDrops" && seen === 0) unmeasured[measure] = "no two sampled frames in a row held focus on one element with a focus indicator drawn";
				for (const measure of Object.keys(measures)) measures[measure] = foundElements.get(measure)?.size ?? 0;
				const result = {
					measures,
					details: [...findings.values()]
				};
				if (Object.keys(unmeasured).length > 0) {
					for (const measure of Object.keys(unmeasured)) delete result.measures[measure];
					result.unmeasured = unmeasured;
				}
				return result;
			}
		};
	}
	var install$1 = window;
	install$1.ouroFeelLayoutStability = createWatch;
	//#endregion
	//#region feel/probe/chrome/common.ts
	var tokenNames = [
		"--ouro-size-0_5",
		"--ouro-size-2",
		"--ouro-size-8",
		"--radius-ouro-sm"
	];
	var tokenFallbacks = { "--radius-ouro-sm": "calc(var(--radius, 0.625rem) * var(--ouro-radius-scale, 1) * 0.6)" };
	var tokenProbes = /* @__PURE__ */ new Map();
	function prepareChromeTokens() {
		for (const token of tokenNames) {
			if (tokenProbes.has(token)) continue;
			const probe = document.createElement("span");
			probe.dataset["ouroFeelInternal"] = token;
			probe.setAttribute("aria-hidden", "true");
			probe.style.cssText = `position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;box-sizing:border-box;margin:0;padding:0;border:0;height:0;overflow:hidden;width:var(${token}${tokenFallbacks[token] ? `, ${tokenFallbacks[token]}` : ""})`;
			document.documentElement.append(probe);
			tokenProbes.set(token, probe);
		}
	}
	function visible$1(element) {
		const style = getComputedStyle(element);
		const rect = element.getBoundingClientRect();
		return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0;
	}
	function nodeName(element) {
		const attributes = [
			"data-ouro",
			"data-ouro-part",
			"data-ouro-control",
			"data-slot",
			"role"
		].map((name) => {
			const value = element.getAttribute(name);
			return value ? `[${name}=${JSON.stringify(value)}]` : "";
		}).join("");
		return `${element.tagName.toLowerCase()}${attributes}`;
	}
	function box$1(element) {
		const rect = element.getBoundingClientRect();
		const scale = window.devicePixelRatio || 1;
		const px = (value) => Math.round(value * scale * 10) / 10;
		return {
			x: px(rect.x),
			y: px(rect.y),
			width: px(rect.width),
			height: px(rect.height)
		};
	}
	function finding(element, measurements, related) {
		return {
			element: nodeName(element),
			bounds: box$1(element),
			...related ? {
				related: nodeName(related),
				relatedBounds: box$1(related)
			} : {},
			measurements
		};
	}
	function tokenPx(token) {
		prepareChromeTokens();
		return tokenProbes.get(token)?.getBoundingClientRect().width ?? 0;
	}
	function radius(element, corner) {
		const value = getComputedStyle(element)[corner].trim();
		const rect = element.getBoundingClientRect();
		if (value.includes("%")) return parseFloat(value) / 100 * Math.min(rect.width, rect.height);
		return Math.min(parseFloat(value) || 0, rect.width / 2, rect.height / 2);
	}
	/** A reason on the element or a box around it allows a rule, as in Ouro check: the rule's name (or `all`) in `data-ouro-allow` and a non-blank `data-ouro-allow-why`. */
	function allowed(element, ...rules) {
		for (let node = element; node; node = node.parentElement) {
			const names = node.getAttribute("data-ouro-allow")?.split(/\s+/) ?? [];
			if (node.getAttribute("data-ouro-allow-why")?.trim() && names.some((name) => name === "all" || rules.includes(name))) return true;
		}
		return false;
	}
	function isSurface(element) {
		if (!visible$1(element) || element.matches("button, a[href], input, textarea, select, svg, img, [data-ouro=\"avatar\"], [data-ouro-avatar-surface]")) return false;
		const style = getComputedStyle(element);
		const round = Math.max(radius(element, "borderTopLeftRadius"), radius(element, "borderTopRightRadius"), radius(element, "borderBottomRightRadius"), radius(element, "borderBottomLeftRadius"));
		const frame = [
			"borderTopWidth",
			"borderRightWidth",
			"borderBottomWidth",
			"borderLeftWidth"
		].some((side) => parseFloat(style[side]) > 0);
		const shadow = hasElevationShadow(element);
		const fill = style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent";
		return round >= tokenPx("--radius-ouro-sm") && (frame || shadow || fill);
	}
	function hasElevationShadow(element) {
		const shadow = getComputedStyle(element).boxShadow;
		if (shadow === "none") return false;
		return [...shadow.matchAll(/(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px(?:\s+(-?\d+(?:\.\d+)?)px)?/g)].some(([, x, y, blur]) => Number(x) !== 0 || Number(y) !== 0 || Number(blur) !== 0);
	}
	function visibleText(element) {
		return Boolean(element.textContent?.trim()) || element.querySelector("img, svg, canvas, video, input, button, [role=button]") !== null;
	}
	function gap(a, b) {
		const dx = Math.max(0, a.left - b.right, b.left - a.right);
		const dy = Math.max(0, a.top - b.bottom, b.top - a.bottom);
		return Math.hypot(dx, dy);
	}
	//#endregion
	//#region feel/probe/chrome/agent-presence.ts
	var presenceMarks = [
		"[data-ouro-avatar-presence]",
		"[data-ouro-presence-shape]",
		"[data-agent-presence]",
		"[data-status-badge]",
		"[data-ouro=\"status\"]",
		"[data-ouro=\"badge\"][data-tone]"
	].join(", ");
	/** The share of an avatar's area a backing must cover to be heavy. */
	var HEAVY_BACKING = .5;
	function filled(style) {
		const colour = style.backgroundColor;
		return colour !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(colour) || style.backgroundImage !== "none";
	}
	/** The picture or glyph the avatar shows. */
	function mark(avatar) {
		for (const candidate of avatar.querySelectorAll("svg, img")) if (visible$1(candidate)) return candidate;
		return null;
	}
	/** A filled box inside the avatar, around its mark, covering at least half of it: a second squircle under the mark. */
	function backing(avatar) {
		const glyph = mark(avatar);
		if (!glyph) return null;
		const outer = avatar.getBoundingClientRect();
		for (let node = glyph.parentElement; node && node !== avatar; node = node.parentElement) {
			if (node.hasAttribute("data-ouro-avatar-surface") || !filled(getComputedStyle(node))) continue;
			const inner = node.getBoundingClientRect();
			if (inner.width * inner.height >= outer.width * outer.height * HEAVY_BACKING) return node;
		}
		return null;
	}
	/** Marks inside a heavy backing squircle that sibling marks in the same row do not have. */
	function heavyBackings() {
		const findings = [];
		const avatars = [...document.querySelectorAll("[data-ouro=\"avatar\"]")].filter((avatar) => visible$1(avatar) && !allowed(avatar, "agent-presence") && avatar.getAttribute("data-shape") !== "group" && mark(avatar));
		for (const parent of new Set(avatars.map((avatar) => avatar.parentElement))) {
			const row = avatars.filter((avatar) => avatar.parentElement === parent).map((avatar) => [avatar, backing(avatar)]);
			if (row.length < 2 || row.every(([, back]) => back) || row.every(([, back]) => !back)) continue;
			for (const [avatar, back] of row) {
				if (!back) continue;
				const outer = avatar.getBoundingClientRect();
				const inner = back.getBoundingClientRect();
				findings.push(finding(avatar, {
					heavyBacking: 1,
					backingShare: inner.width * inner.height / (outer.width * outer.height),
					siblingsWithout: row.filter(([, other]) => !other).length
				}, back));
			}
		}
		return findings;
	}
	function agentPresence() {
		const findings = [...heavyBackings()];
		for (const agent of document.querySelectorAll("[data-ouro=\"avatar\"][data-shape=\"agent\"], [data-ouro=\"avatar\"][data-agent], [data-ouro-agent-identity]")) {
			const indicators = [...agent.querySelectorAll(presenceMarks)];
			if (indicators.length === 0 && agent.matches("[data-presence]:not([data-presence=''])")) indicators.push(agent);
			for (const indicator of indicators) findings.push(finding(agent, { presenceIndicator: 1 }, indicator));
		}
		return findings;
	}
	//#endregion
	//#region feel/probe/chrome/elevation-mismatch.ts
	function elevationMismatch() {
		const scale = window.devicePixelRatio || 1;
		const maxGap = tokenPx("--ouro-size-8") * scale;
		const candidates = [...document.querySelectorAll("body *")].filter((element) => isSurface(element) && !element.matches("[role=\"group\"], [role=\"radiogroup\"]"));
		const findings = [];
		for (const outer of candidates) {
			if (!hasElevationShadow(outer)) continue;
			for (const child of [...outer.children]) if (candidates.includes(child) && hasElevationShadow(child)) findings.push(finding(child, { nestedElevation: 1 }, outer));
		}
		const parents = new Set(candidates.map((element) => element.parentElement).filter((element) => element !== null));
		for (const parent of parents) {
			const siblings = candidates.filter((element) => element.parentElement === parent);
			for (let first = 0; first < siblings.length; first++) for (let second = first + 1; second < siblings.length; second++) {
				const a = siblings[first];
				const b = siblings[second];
				if (/^(absolute|fixed)$/.test(getComputedStyle(a).position) || /^(absolute|fixed)$/.test(getComputedStyle(b).position)) continue;
				if (gap(a.getBoundingClientRect(), b.getBoundingClientRect()) * scale <= maxGap && hasElevationShadow(a) !== hasElevationShadow(b)) findings.push(finding(b, { elevationDelta: 1 }, a));
			}
		}
		return findings;
	}
	//#endregion
	//#region feel/probe/chrome/label-grouping.ts
	function labelControls() {
		const pairs = [];
		for (const label of document.querySelectorAll("label")) {
			const control = label.control;
			if (control) pairs.push({
				label,
				control
			});
		}
		for (const control of document.querySelectorAll("[aria-labelledby]")) for (const id of control.getAttribute("aria-labelledby").split(/\s+/)) {
			const label = document.getElementById(id);
			if (label) pairs.push({
				label,
				control
			});
		}
		return pairs;
	}
	function selected(control) {
		return control.getAttribute("aria-pressed") === "true" || control.getAttribute("aria-selected") === "true" || control.hasAttribute("aria-current") && control.getAttribute("aria-current") !== "false" || control.getAttribute("data-state") === "on";
	}
	/** The box a composite control draws around its parts (a multi-select's chips and remove buttons): the control and the boxes around it that the label is not in. */
	function ownBox(control, label) {
		if (!control.hasAttribute("data-ouro-control")) return control;
		let box = control;
		while (box.parentElement && box.parentElement !== document.body && !box.parentElement.contains(label) && box.parentElement.querySelectorAll("label").length === 0) box = box.parentElement;
		return box;
	}
	function labelNearForeignIcon() {
		const findings = [];
		for (const { label, control } of labelControls()) {
			if (label === control || !visible$1(label) || !visible$1(control)) continue;
			if (label.closest("[data-ouro-control]") === control.closest("[data-ouro-control]") && label.closest("[data-ouro-control]")) continue;
			const labelBox = label.getBoundingClientRect();
			const own = ownBox(control, label);
			const ownDistance = gap(labelBox, own.getBoundingClientRect());
			if (!Number.isFinite(ownDistance)) continue;
			const controlGroup = control.closest("[data-ouro-control]");
			for (const icon of document.querySelectorAll("button svg, button img, button [data-ouro-icon], a[href] svg, a[href] img, [role=button] svg, [role=button] img, [role=tab] svg, [role=tab] img")) {
				const iconControl = icon.closest("button, a[href], [role=button], [role=tab]");
				if (!iconControl || iconControl === control || selected(iconControl) && iconControl.contains(label) || !icon.getClientRects().length) continue;
				if (controlGroup && iconControl.closest("[data-ouro-control]") === controlGroup) continue;
				if (own.contains(iconControl)) continue;
				const iconDistance = gap(labelBox, icon.getBoundingClientRect());
				if (iconDistance < ownDistance) {
					const entry = finding(label, {
						ownControlDistance: ownDistance * (window.devicePixelRatio || 1),
						unrelatedIconDistance: iconDistance * (window.devicePixelRatio || 1)
					}, iconControl);
					entry.relatedElements = [{
						element: nodeName(control),
						bounds: box$1(control)
					}];
					findings.push(entry);
					break;
				}
			}
		}
		return findings;
	}
	/** How far a label's words may reach outside their own item, in CSS pixels, and still sit inside it. */
	var LABEL_REACH_LIMIT = .5;
	var activeItems = "[aria-current]:not([aria-current=\"false\"]), [role=\"tab\"][aria-selected=\"true\"], [role=\"option\"][aria-selected=\"true\"], [role=\"treeitem\"][aria-selected=\"true\"], [role=\"menuitemradio\"][aria-checked=\"true\"]";
	function truncates(element) {
		const style = getComputedStyle(element);
		return style.textOverflow === "ellipsis" && style.overflowX !== "visible";
	}
	/** A screen-reader-only box: clipped to a pixel or two, so its words are never drawn. */
	function visuallyHidden(element) {
		const style = getComputedStyle(element);
		if (style.overflowX === "visible" && style.overflowY === "visible") return false;
		const { width, height } = element.getBoundingClientRect();
		return width <= 2 || height <= 2;
	}
	/** The boxes where an element's words are drawn, however their element is sized. Words in an ellipsized box are skipped: only what fits is drawn. */
	function wordBoxes(label) {
		const boxes = [];
		const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const parent = node.parentElement;
			if (!node.textContent?.trim() || !parent || !visible$1(parent)) continue;
			let cut = false;
			for (let up = parent; up; up = up.parentElement) {
				if (truncates(up) || visuallyHidden(up)) cut = true;
				if (up === label) break;
			}
			if (cut) continue;
			const range = document.createRange();
			range.selectNodeContents(node);
			boxes.push(...range.getClientRects());
		}
		return boxes;
	}
	/** The elements that name an item: those it is labelled by, else its own words (an item that holds other controls names none). */
	function namesOf(item) {
		const named = (item.getAttribute("aria-labelledby") ?? "").split(/\s+/).flatMap((id) => document.getElementById(id) ?? []);
		if (named.length > 0) return named;
		return item.querySelector("button, a[href], [role=button], [tabindex]") ? [] : [item];
	}
	/**
	* The active Place's label box sits inside its own item's box, within half a pixel, in this frame. A label drawn outside its
	* item reads as the caption of whatever is beside it. Opt out with `data-ouro-allow="label-grouping"` and a reason.
	*/
	function labelOutsideItem() {
		const findings = [];
		for (const item of document.querySelectorAll(activeItems)) {
			if (!visible$1(item) || allowed(item, "label-grouping")) continue;
			const own = item.getBoundingClientRect();
			for (const label of namesOf(item)) {
				if (truncates(label)) continue;
				for (const words of wordBoxes(label)) {
					const reach = Math.max(own.left - words.left, words.right - own.right, own.top - words.top, words.bottom - own.bottom) * (window.devicePixelRatio || 1);
					if (reach <= .5 * (window.devicePixelRatio || 1)) continue;
					findings.push(finding(label, {
						reachOutside: reach,
						limit: LABEL_REACH_LIMIT
					}, item));
					break;
				}
			}
		}
		return findings;
	}
	var worst = /* @__PURE__ */ new Map();
	/** Called on every animation frame while a case is watched: keeps, per label, the frame it reached farthest outside its item. */
	function sampleLabelFrame() {
		if (!document.querySelector(activeItems)) return;
		for (const found of labelOutsideItem()) {
			const key = `${found.element}|${found.related}`;
			const before = worst.get(key);
			if (!before || found.measurements["reachOutside"] > before.measurements["reachOutside"]) worst.set(key, found);
		}
	}
	function resetLabelFrames() {
		worst.clear();
	}
	/** Labels outside their own item at this frame or at any sampled frame, plus a label nearer another control's icon than its own control. */
	function labelGrouping() {
		const now = labelOutsideItem();
		const seen = new Set(now.map((found) => `${found.element}|${found.related}`));
		const earlier = [...worst].filter(([key]) => !seen.has(key)).map(([, found]) => found);
		return [
			...now,
			...earlier,
			...labelNearForeignIcon()
		];
	}
	//#endregion
	//#region feel/probe/chrome/nested-surface.ts
	function nestedSurface() {
		const insetLimit = tokenPx("--ouro-size-2") * (window.devicePixelRatio || 1);
		const scale = window.devicePixelRatio || 1;
		const candidates = [...document.querySelectorAll("body *")].filter(isSurface);
		const findings = [];
		for (const outer of candidates) {
			const outerBox = outer.getBoundingClientRect();
			for (const inner of [...outer.children]) {
				if (!candidates.includes(inner)) continue;
				const innerBox = inner.getBoundingClientRect();
				const insets = [
					(innerBox.top - outerBox.top) * scale,
					(outerBox.right - innerBox.right) * scale,
					(outerBox.bottom - innerBox.bottom) * scale,
					(innerBox.left - outerBox.left) * scale
				];
				if (insets.every((value) => value >= 0 && value <= insetLimit)) findings.push(finding(inner, {
					topInset: insets[0],
					rightInset: insets[1],
					bottomInset: insets[2],
					leftInset: insets[3]
				}, outer));
			}
		}
		for (const divider of document.querySelectorAll("hr, [role=separator]")) {
			if (!visible$1(divider) || divider.matches("[data-ouro-control], [tabindex]:not([tabindex='-1'])")) continue;
			const previousHasText = divider.previousElementSibling !== null && visibleText(divider.previousElementSibling);
			if (previousHasText !== (divider.nextElementSibling !== null && visibleText(divider.nextElementSibling))) findings.push(finding(divider, { emptySide: previousHasText ? 1 : -1 }, previousHasText ? divider.previousElementSibling : divider.nextElementSibling ?? void 0));
		}
		const line = tokenPx("--ouro-size-0_5") * scale;
		for (const element of document.querySelectorAll("body *")) {
			if (!visible$1(element) || element.children.length > 0 || visibleText(element)) continue;
			if (!element.matches("div") || element.matches("button, a[href], input, textarea, select, [role], [contenteditable], [data-ouro-control]")) continue;
			const style = getComputedStyle(element);
			const decorated = style.backgroundColor !== "rgba(0, 0, 0, 0)" || [
				"borderTopWidth",
				"borderRightWidth",
				"borderBottomWidth",
				"borderLeftWidth"
			].some((side) => parseFloat(style[side]) > 0) || style.boxShadow !== "none";
			const rect = element.getBoundingClientRect();
			const parent = element.parentElement?.getBoundingClientRect();
			if (!decorated || parent === void 0 || rect.width < parent.width * .75 || rect.width < rect.height * 2 || rect.height * scale <= line) continue;
			const siblings = [...element.parentElement.children];
			const index = siblings.indexOf(element);
			const content = siblings.slice(0, index).find(visibleText);
			if (!content) continue;
			findings.push(finding(element, {
				bandHeight: Math.round(rect.height * scale * 10) / 10,
				line: Math.round(line * 10) / 10
			}, content));
		}
		return findings;
	}
	//#endregion
	//#region feel/probe/chrome/pane-edge-mismatch.ts
	/** A pane runs the height of the box it sits in; a corner cell or a tile in a grid does not. */
	function spansParent(element) {
		const parent = element.parentElement?.getBoundingClientRect();
		return !parent || element.getBoundingClientRect().height >= parent.height / 2;
	}
	function paneEdgeMismatch() {
		const threshold = 1;
		const maxGap = tokenPx("--ouro-size-8") * (window.devicePixelRatio || 1);
		const round = tokenPx("--radius-ouro-sm") * (window.devicePixelRatio || 1);
		const scale = window.devicePixelRatio || 1;
		const candidates = [...document.querySelectorAll("body *")].filter((element) => isSurface(element) && !element.matches("[data-ouro=\"skeleton\"], [data-ouro-part=\"ring\"], th, td, [role=\"cell\"], [role=\"gridcell\"], [role=\"columnheader\"], [role=\"rowheader\"]") && !allowed(element, "near-miss", "pane-edge-mismatch") && spansParent(element) && element.getBoundingClientRect().width * scale >= round * 2 && element.getBoundingClientRect().height * scale >= round * 2);
		const findings = [];
		for (const parent of new Set(candidates.map((element) => element.parentElement).filter((element) => element !== null))) {
			const siblings = candidates.filter((element) => element.parentElement === parent);
			for (let first = 0; first < siblings.length; first++) for (let second = first + 1; second < siblings.length; second++) {
				const a = siblings[first];
				const b = siblings[second];
				const ar = a.getBoundingClientRect();
				const br = b.getBoundingClientRect();
				const [left, right] = ar.left <= br.left ? [a, b] : [b, a];
				const l = left.getBoundingClientRect();
				const r = right.getBoundingClientRect();
				const deviceGap = Math.max(0, r.left - l.right) * scale;
				if (deviceGap > maxGap || r.left < l.right - threshold / scale || Math.min(l.bottom, r.bottom) <= Math.max(l.top, r.top)) continue;
				const edges = {
					top: Math.abs(l.top - r.top) * scale,
					bottom: Math.abs(l.bottom - r.bottom) * scale
				};
				const topRadiusDelta = Math.abs(radius(left, "borderTopRightRadius") - radius(right, "borderTopLeftRadius")) * scale;
				const bottomRadiusDelta = Math.abs(radius(left, "borderBottomRightRadius") - radius(right, "borderBottomLeftRadius")) * scale;
				const mismatchedCorners = radius(left, "borderTopRightRadius") === 0 && radius(right, "borderTopLeftRadius") >= round / scale || radius(left, "borderBottomRightRadius") === 0 && radius(right, "borderBottomLeftRadius") >= round / scale || radius(right, "borderTopLeftRadius") === 0 && radius(left, "borderTopRightRadius") >= round / scale || radius(right, "borderBottomLeftRadius") === 0 && radius(left, "borderBottomRightRadius") >= round / scale;
				if (edges.top > threshold || edges.bottom > threshold || mismatchedCorners) findings.push(finding(right, {
					topEdgeDelta: Math.round(edges.top * 10) / 10,
					bottomEdgeDelta: Math.round(edges.bottom * 10) / 10,
					topRadiusDelta: Math.round(topRadiusDelta * 10) / 10,
					bottomRadiusDelta: Math.round(bottomRadiusDelta * 10) / 10,
					gap: Math.round(deviceGap * 10) / 10
				}, left));
			}
		}
		return findings;
	}
	//#endregion
	//#region feel/probe/chrome/text-off-center.ts
	var controls = "button, a[data-ouro=button], [data-ouro=badge], input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=file], [type=hidden], [type=image]), select, textarea, [role=button], [role=tab], [role=option], [role=menuitem], [role=checkbox], [role=radio], [role=switch], [role=combobox], [role=spinbutton], [role=menuitemcheckbox], [role=menuitemradio], [role=treeitem]";
	function px(value) {
		return Number.parseFloat(value) || 0;
	}
	function contentCenter(element, rect, scale) {
		return rect.top + (px(getComputedStyle(element).borderTopWidth) + element.clientHeight / 2) * scale;
	}
	function contentFrame(control, text) {
		for (let ancestor = text.parentElement; ancestor && ancestor !== control; ancestor = ancestor.parentElement) if (isSurface(ancestor)) return ancestor;
		return control;
	}
	function isEmoji(text) {
		return /\p{Extended_Pictographic}/u.test(text);
	}
	function textRects(control) {
		const rects = [];
		let first = null;
		const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT, { acceptNode(node) {
			const parent = node.parentElement;
			const rect = parent?.getBoundingClientRect();
			return node.textContent?.trim() && parent && rect && rect.width > 1 && rect.height > 1 && visible$1(parent) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
		} });
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			first ??= node;
			const range = document.createRange();
			range.selectNodeContents(node);
			rects.push(...range.getClientRects());
		}
		return {
			first,
			rects
		};
	}
	function trimTakesEffect(textStyle, cap) {
		const heightOf = (trim) => {
			const sample = document.createElement("span");
			sample.textContent = "H";
			sample.style.cssText = `position:fixed;visibility:hidden;display:inline-block;margin:0;padding:0;border:0;white-space:nowrap;font:${textStyle.fontStyle} ${textStyle.fontWeight} ${textStyle.fontSize}/${textStyle.lineHeight === "normal" ? "normal" : textStyle.lineHeight} ${textStyle.fontFamily};text-box:${trim}`;
			document.body.append(sample);
			const height = sample.getBoundingClientRect().height;
			sample.remove();
			return height;
		};
		const trimmed = heightOf("trim-both cap alphabetic");
		return heightOf("none") - trimmed > 1 && Math.abs(trimmed - cap) <= 1.5;
	}
	function textOffCenter() {
		const threshold = .5;
		const scale = window.devicePixelRatio || 1;
		const findings = [];
		const context = document.createElement("canvas").getContext("2d");
		if (!context) return findings;
		for (const control of document.querySelectorAll(controls)) {
			if (!visible$1(control)) continue;
			if (control.closest("[data-test-harness]")) continue;
			const style = getComputedStyle(control);
			const rect = control.getBoundingClientRect();
			const field = control.matches("input, textarea");
			const input = control;
			const placeholder = field && !input.value;
			const value = field ? input.value || input.placeholder : "";
			const textStyle = placeholder ? getComputedStyle(control, "::placeholder") : style;
			context.font = `${textStyle.fontStyle} ${textStyle.fontWeight} ${textStyle.fontSize} ${textStyle.fontFamily}`;
			const metrics = context.measureText(value || "H");
			const ascent = metrics.fontBoundingBoxAscent || metrics.actualBoundingBoxAscent;
			const descent = metrics.fontBoundingBoxDescent || metrics.actualBoundingBoxDescent;
			const lineHeight = style.lineHeight === "normal" ? ascent + descent : px(style.lineHeight);
			const element = control;
			const elementScale = rect.height / (element.offsetHeight || rect.height || 1);
			const paddingTop = px(style.paddingTop);
			const paddingBottom = px(style.paddingBottom);
			const borderTop = px(style.borderTopWidth);
			const contentHeight = element.clientHeight - paddingTop - paddingBottom;
			if (rect.height > 72 * elementScale || contentHeight <= lineHeight || contentHeight >= lineHeight * 2) continue;
			let baseline;
			let inkCenter;
			let cap = context.measureText("H").actualBoundingBoxAscent;
			let inkTop;
			let inkBottom;
			let trimmed;
			if (field) {
				if (!value) continue;
				const contentTop = rect.top + borderTop * elementScale + paddingTop * elementScale;
				baseline = control.matches("input") ? contentTop + (contentHeight / 2 + (ascent - descent) / 2) * elementScale : contentTop + ((lineHeight - ascent - descent) / 2 + ascent) * elementScale;
				const fieldTrim = style.getPropertyValue("text-box-trim") || style.textBoxTrim || "";
				trimmed = control.matches("input") && Boolean(fieldTrim && fieldTrim !== "none") && trimTakesEffect(textStyle, cap);
				if (trimmed) baseline = contentTop + (contentHeight / 2 + cap / 2) * elementScale;
				inkCenter = baseline - cap * elementScale / 2;
				inkTop = baseline - cap * elementScale;
				inkBottom = baseline;
			} else {
				const { first, rects } = textRects(control);
				if (!first || rects.length === 0 || rects.some((line) => Math.abs(line.top - rects[0].top) > 2)) continue;
				if (isEmoji(first.textContent ?? "")) continue;
				if (style.display.includes("flex") && style.flexDirection.startsWith("column")) continue;
				const line = rects[0];
				if ([...control.querySelectorAll("svg, img, canvas, video")].some((icon) => {
					const iconRect = icon.getBoundingClientRect();
					return iconRect.width > 1 && iconRect.height > 1 && (iconRect.bottom <= line.top + 1 || iconRect.top >= line.bottom - 1);
				})) continue;
				const ownerStyle = getComputedStyle(first.parentElement);
				context.font = `${ownerStyle.fontStyle} ${ownerStyle.fontWeight} ${ownerStyle.fontSize} ${ownerStyle.fontFamily}`;
				let trim = "";
				for (let ancestor = first.parentElement; ancestor; ancestor = ancestor.parentElement) {
					const ancestorStyle = getComputedStyle(ancestor);
					trim ||= ancestorStyle.getPropertyValue("text-box-trim") || ancestorStyle.textBoxTrim || "";
					if (ancestor === control) break;
				}
				trimmed = Boolean(trim && trim !== "none") && trimTakesEffect(ownerStyle, context.measureText("H").actualBoundingBoxAscent);
				const frame = contentFrame(control, first);
				const frameBox = frame.getBoundingClientRect();
				const frameElement = frame;
				const frameScale = frameBox.height / (frameElement.offsetHeight || frameBox.height || 1);
				if (trimmed) {
					const textBox = first.parentElement.getBoundingClientRect();
					inkCenter = textBox.top + textBox.height / 2;
					inkTop = textBox.top;
					inkBottom = textBox.bottom;
					cap = textBox.height / frameScale;
				} else {
					baseline = line.top + context.measureText(first.textContent).fontBoundingBoxAscent * frameScale;
					inkCenter = baseline - cap * frameScale / 2;
					inkTop = baseline - cap * frameScale;
					inkBottom = baseline;
				}
				const center = contentCenter(frameElement, frameBox, frameScale);
				const delta = Math.abs(inkCenter - center) * scale;
				if (delta > threshold) findings.push(finding(frame, {
					inkTop: inkTop * scale,
					inkBottom: inkBottom * scale,
					contentCenter: center * scale,
					centerDelta: delta,
					lineHeight: lineHeight * scale,
					cap: cap * scale,
					trimmed: trimmed ? 1 : 0,
					threshold
				}, frame !== control ? control : void 0));
				continue;
			}
			const center = contentCenter(element, rect, elementScale);
			const delta = Math.abs(inkCenter - center) * scale;
			if (delta > threshold) findings.push(finding(control, {
				inkTop: inkTop * scale,
				inkBottom: inkBottom * scale,
				contentCenter: center * scale,
				centerDelta: delta,
				lineHeight: lineHeight * scale,
				cap: cap * scale,
				trimmed: trimmed ? 1 : 0,
				threshold
			}));
		}
		return findings;
	}
	//#endregion
	//#region feel/probe/chrome/index.ts
	var chromeChecks = {
		paneEdgeMismatch,
		nestedSurface,
		labelGrouping,
		elevationMismatch,
		textOffCenter,
		agentPresence
	};
	function measureChrome() {
		const evidenceLimit = 50;
		const evidence = {};
		const measures = {};
		const omitted = {};
		for (const [name, check] of Object.entries(chromeChecks)) {
			const findings = check();
			measures[name] = findings.length;
			evidence[name] = findings.slice(0, evidenceLimit);
			omitted[name] = Math.max(0, findings.length - evidenceLimit);
		}
		return {
			measures,
			evidence,
			omitted
		};
	}
	//#endregion
	//#region feel/probe/motion.ts
	/** Watches browser animations and, when requested, a drag target. */
	function createMotionProbe(options) {
		const details = [];
		const seen = /* @__PURE__ */ new WeakSet();
		const findings = /* @__PURE__ */ new WeakMap();
		const counts = {
			motionProperties: 0,
			motionDurations: 0,
			motionEasing: 0,
			motionKeyboard: 0,
			motionGesture: 0,
			motionInterruption: 0
		};
		const unmeasured = {};
		const supportsAnimations = typeof document.getAnimations === "function" && typeof KeyframeEffect !== "undefined";
		let keyboard = false;
		const keyboardTargets = /* @__PURE__ */ new Set();
		let keyGeneration = 0;
		let drag;
		let active = true;
		let frame = 0;
		let sampled = false;
		let actionId = 0;
		let pointerClick = false;
		const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
		if (options.frequent) counts.motionFrequent = 0;
		if (reduced) counts.motionReduced = 0;
		const name = (el) => {
			if (el.id) return `${el.tagName.toLowerCase()}#${CSS.escape(el.id)}`;
			const parent = el.parentElement;
			return parent ? `${name(parent)} > ${el.tagName.toLowerCase()}:nth-child(${[...parent.children].indexOf(el) + 1})` : el.tagName.toLowerCase();
		};
		const add = (measure, element, detail) => {
			let perMeasure = findings.get(element);
			if (!perMeasure) findings.set(element, perMeasure = /* @__PURE__ */ new Map());
			const previous = perMeasure.get(measure);
			if (previous?.action === actionId) {
				const finding = details[previous.index];
				if (!finding.detail.split("; ").includes(detail)) finding.detail += `; ${detail}`;
				return;
			}
			perMeasure.set(measure, {
				action: actionId,
				index: details.length
			});
			counts[measure] = (counts[measure] ?? 0) + 1;
			details.push({
				measure,
				element: name(element),
				detail
			});
		};
		const coordinate = (event) => options.axis === "y" ? event.clientY : event.clientX;
		const position = (element) => {
			const box = element.getBoundingClientRect();
			return options.axis === "y" ? box.y : box.x;
		};
		const target = () => options.gesture ? document.querySelector(options.gesture) : null;
		const animations = () => supportsAnimations ? document.getAnimations() : [];
		const easingValue = (value) => {
			const style = document.createElement("div").style;
			style.animationTimingFunction = value;
			const normalized = style.animationTimingFunction;
			const canonical = {
				linear: "cubic-bezier(0, 0, 1, 1)",
				ease: "cubic-bezier(0.25, 0.1, 0.25, 1)",
				"ease-in": "cubic-bezier(0.42, 0, 1, 1)",
				"ease-out": "cubic-bezier(0, 0, 0.58, 1)",
				"ease-in-out": "cubic-bezier(0.42, 0, 0.58, 1)",
				"step-start": "steps(1, start)",
				"step-end": "steps(1, end)"
			}[normalized] ?? normalized;
			const bezier = /^cubic-bezier\(([^)]+)\)$/.exec(canonical);
			if (bezier) return `cubic-bezier(${bezier[1].split(",").map((part) => Number(part.trim())).join(",")})`;
			return canonical.replace(/\s+/g, "");
		};
		const completed = /* @__PURE__ */ new WeakMap();
		const scan = () => {
			for (const animation of animations()) {
				if (seen.has(animation) || animation.playState === "idle") continue;
				const effect = animation.effect;
				if (!(effect instanceof KeyframeEffect) || !(effect.target instanceof Element)) continue;
				seen.add(animation);
				const el = effect.target;
				const keyframes = effect.getKeyframes();
				const keys = [...new Set(keyframes.flatMap((keyframe) => Object.keys(keyframe)))];
				const metadata = /* @__PURE__ */ new Set([
					"offset",
					"computedOffset",
					"easing",
					"composite"
				]);
				const allowed = /* @__PURE__ */ new Set([
					"transform",
					"translate",
					"rotate",
					"scale",
					"opacity"
				]);
				const transition = typeof CSSTransition !== "undefined" ? animation instanceof CSSTransition : "transitionProperty" in animation;
				const color = /^(color|backgroundColor|border(?:Top|Right|Bottom|Left|BlockStart|BlockEnd|InlineStart|InlineEnd)?Color|outlineColor|textDecorationColor|fill|stroke)$/;
				const changes = (key) => {
					const values = keyframes.flatMap((keyframe) => key in keyframe ? [keyframe[key]] : []);
					return values.length < 2 || values.some((value) => value !== values[0]);
				};
				const custom = keys.filter((key) => key.startsWith("--") && changes(key));
				if (custom.length) {
					const reason = `animated custom properties (${custom.join(", ")}) may affect other properties; their visible effect is not observable`;
					unmeasured.motionProperties = reason;
					if (reduced) unmeasured.motionReduced = reason;
				}
				const forbidden = keys.filter((key) => !key.startsWith("--") && !metadata.has(key) && key !== "visibility" && !allowed.has(key) && !(transition && color.test(key)) && changes(key));
				if (forbidden.length) add("motionProperties", el, `animated properties: ${forbidden.join(", ")}`);
				const reducedForbidden = keys.filter((key) => /^(transform|translate|rotate|scale|top|right|bottom|left|inset(?:Block|Inline)?(?:Start|End)?|(?:min|max)?(?:Width|Height|InlineSize|BlockSize)|width|height|inlineSize|blockSize|margin.*|padding.*|gap|rowGap|columnGap|flexBasis|gridTemplate(?:Columns|Rows)|fontSize|lineHeight|letterSpacing|wordSpacing)$/.test(key) && changes(key));
				if (reduced && reducedForbidden.length) add("motionReduced", el, `reduced-motion animated properties: ${reducedForbidden.join(", ")}`);
				const duration = effect.getComputedTiming().duration;
				if (typeof duration === "number" && duration > 0) {
					const style = getComputedStyle(el);
					const durations = [];
					const easings = [];
					let fast;
					for (let i = 0; i < style.length; i++) {
						const property = style.item(i);
						const value = style.getPropertyValue(property).trim();
						if (property.startsWith("--ouro-duration-")) {
							const match = /^([\d.]+)\s*(ms|s)$/.exec(value);
							if (match) {
								const parsed = Number(match[1]) * (match[2] === "s" ? 1e3 : 1);
								durations.push(parsed);
								if (property === "--ouro-duration-fast") fast = parsed;
							}
						} else if (property.startsWith("--ouro-ease-")) {
							const normalized = easingValue(value);
							if (normalized) easings.push(normalized);
						}
					}
					const timing = effect.getTiming();
					if (timing.delay !== 0 || timing.iterations !== 1 || timing.endDelay !== 0) details.push({
						measure: "motionTiming",
						element: name(el),
						detail: `duration ${duration}ms; delay ${timing.delay}ms; end delay ${timing.endDelay}ms; iterations ${timing.iterations}`
					});
					const declared = transition ? style.transitionDuration.split(",").map((part) => {
						const match = /^\s*([\d.]+)(ms|s)\s*$/.exec(part);
						return match ? Number(match[1]) * (match[2] === "s" ? 1e3 : 1) : -1;
					}).filter((value) => durations.some((token) => Math.abs(token - value) < .1)) : [];
					const kind = transition ? `${animation.transitionProperty}` : "";
					const fullOn = durations.find((value) => Math.abs(value - duration) < .1);
					const earlier = transition ? completed.get(el)?.get(kind) ?? 0 : 0;
					const onToken = fullOn !== void 0 || declared.some((value) => duration <= value + .1) || earlier > 0 && duration <= earlier + .1;
					if (transition && fullOn !== void 0) {
						const byProperty = completed.get(el) ?? /* @__PURE__ */ new Map();
						byProperty.set(kind, Math.max(byProperty.get(kind) ?? 0, fullOn));
						completed.set(el, byProperty);
					}
					if (!durations.length) unmeasured.motionDurations = "no readable --ouro-duration-* tokens on an animated element";
					else if (!onToken) add("motionDurations", el, `duration ${duration}ms, delay ${timing.delay}ms, iterations ${timing.iterations}: duration does not match a readable Ouro duration token`);
					const effectEasing = timing.easing ?? "linear";
					const segmentEasings = keyframes.slice(0, -1).map((keyframe) => keyframe.easing ?? "linear");
					const linear = easingValue("linear");
					const segmentsAreNeutral = segmentEasings.every((value) => easingValue(value) === linear);
					if (transition && keys.filter((key) => !key.startsWith("--") && !metadata.has(key) && changes(key)).every((key) => color.test(key) || key === "opacity")) easings.push(easingValue("ease"));
					const actualEasings = segmentsAreNeutral ? [effectEasing] : easingValue(effectEasing) === linear ? segmentEasings : [effectEasing, ...segmentEasings];
					if (!easings.length) unmeasured.motionEasing = "no readable --ouro-ease-* tokens on an animated element";
					else if (actualEasings.some((value) => !easings.includes(easingValue(value)))) add("motionEasing", el, `easing ${actualEasings.join(", ")} does not match a readable Ouro easing token (animating ${keys.filter((key) => !metadata.has(key) && changes(key)).join(", ")}${transition ? "; CSS transition" : ""})`);
					if (options.frequent && !el.closest("[data-ouro=\"toaster\"], [data-ouro=\"toast\"]")) {
						if (fast === void 0) unmeasured.motionFrequent = "no readable --ouro-duration-fast token on an animated element";
						else if (duration > fast + .1 || !onToken) add("motionFrequent", el, `frequent interaction duration ${duration}ms does not match a duration token at or under --ouro-duration-fast (${fast}ms)`);
					}
					if (keyboard && [...keyboardTargets].some((target) => target === el || target.contains(el))) add("motionKeyboard", el, `motion lasting ${duration}ms was observed on the keyboard target or its controlled element within two frames of keyboard input`);
				}
			}
		};
		const tick = () => {
			if (!active) return;
			sampled = true;
			scan();
			frame = requestAnimationFrame(tick);
		};
		const keydown = (event) => {
			if ([
				"Shift",
				"Control",
				"Alt",
				"Meta",
				"AltGraph",
				"CapsLock",
				"NumLock",
				"ScrollLock"
			].includes(event.key)) return;
			scan();
			actionId++;
			pointerClick = false;
			keyboard = true;
			keyboardTargets.clear();
			if (event.target instanceof Element) {
				keyboardTargets.add(event.target);
				for (const id of (event.target.getAttribute("aria-controls") ?? "").split(/\s+/)) {
					const controlled = document.getElementById(id);
					if (controlled) keyboardTargets.add(controlled);
				}
			}
			const generation = ++keyGeneration;
			requestAnimationFrame(() => requestAnimationFrame(() => {
				if (keyGeneration === generation) keyboard = false;
			}));
		};
		const focus = (event) => {
			if (keyboard && event.target instanceof Element) keyboardTargets.add(event.target);
		};
		const down = (event) => {
			scan();
			actionId++;
			pointerClick = true;
			const el = target();
			if (!el || !(event.target instanceof Node) || !el.contains(event.target)) return;
			const before = position(el);
			drag = {
				pointer: event.pointerId,
				start: coordinate(event),
				origin: before,
				distance: 0,
				pending: false
			};
			if (animations().some((animation) => animation.playState === "running" && animation.effect?.target === el)) requestAnimationFrame(() => {
				if (!active || !el.isConnected) return;
				const change = position(el) - before;
				const stillRunning = animations().some((animation) => animation.playState === "running" && animation.effect?.target === el);
				if (Math.abs(change) >= .5 || stillRunning) add("motionInterruption", el, `after interruption moved ${change.toFixed(1)}px; animation ${stillRunning ? "still running" : "stopped"}`);
			});
		};
		const move = (event) => {
			const el = target();
			const current = drag;
			if (!el || !current || current.pointer !== event.pointerId) return;
			current.distance = coordinate(event) - current.start;
			if (Math.abs(current.distance) < 1 || current.pending) return;
			current.pending = true;
			requestAnimationFrame(() => requestAnimationFrame(() => {
				if (!active || !el.isConnected) return;
				current.pending = false;
				const distance = current.distance;
				const moved = position(el) - current.origin;
				if (Math.abs(moved - distance) >= 1) add("motionGesture", el, `pointer moved ${distance.toFixed(1)}px, element moved ${moved.toFixed(1)}px`);
			}));
		};
		const up = (event) => {
			if (drag?.pointer === event.pointerId) drag = void 0;
		};
		const hover = () => {
			scan();
			actionId++;
		};
		const click = (event) => {
			scan();
			if ((!pointerClick || event.detail === 0) && !keyboard) actionId++;
			pointerClick = false;
		};
		const existing = animations();
		for (const animation of existing) seen.add(animation);
		document.addEventListener("keydown", keydown, true);
		document.addEventListener("focusin", focus, true);
		document.addEventListener("pointerdown", down, true);
		document.addEventListener("pointermove", move, true);
		document.addEventListener("pointerup", up, true);
		document.addEventListener("pointercancel", up, true);
		document.addEventListener("pointerover", hover, true);
		document.addEventListener("click", click, true);
		document.addEventListener("animationstart", scan, true);
		document.addEventListener("transitionrun", scan, true);
		if (supportsAnimations) frame = requestAnimationFrame(tick);
		return { stop() {
			scan();
			active = false;
			cancelAnimationFrame(frame);
			document.removeEventListener("keydown", keydown, true);
			document.removeEventListener("focusin", focus, true);
			document.removeEventListener("pointerdown", down, true);
			document.removeEventListener("pointermove", move, true);
			document.removeEventListener("pointerup", up, true);
			document.removeEventListener("pointercancel", up, true);
			document.removeEventListener("pointerover", hover, true);
			document.removeEventListener("click", click, true);
			document.removeEventListener("animationstart", scan, true);
			document.removeEventListener("transitionrun", scan, true);
			const applicable = [
				"motionProperties",
				"motionDurations",
				"motionEasing",
				"motionKeyboard",
				...options.frequent ? ["motionFrequent"] : [],
				...reduced ? ["motionReduced"] : []
			];
			if (!supportsAnimations) for (const key of [...applicable, "motionInterruption"]) unmeasured[key] = "browser animation inspection is unavailable";
			if (!sampled) for (const key of applicable) unmeasured[key] ??= "no animation frame was sampled";
			if (typeof matchMedia !== "function") unmeasured.motionReduced ??= "reduced-motion preference is unavailable";
			for (const key of Object.keys(unmeasured)) if (counts[key] === 0) delete counts[key];
			return {
				measures: counts,
				unmeasured,
				motionDetails: details
			};
		} };
	}
	//#endregion
	//#region feel/probe/inspection.ts
	var primaryIds = /* @__PURE__ */ new WeakMap();
	var nextPrimaryId = 1;
	var documentId = `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
	var separatorSnapshots = /* @__PURE__ */ new WeakMap();
	var paintProperties = [
		"color",
		"background-color",
		"background-image",
		"border-top-color",
		"border-right-color",
		"border-bottom-color",
		"border-left-color",
		"border-top-style",
		"border-right-style",
		"border-bottom-style",
		"border-left-style",
		"border-top-width",
		"border-right-width",
		"border-bottom-width",
		"border-left-width",
		"box-shadow",
		"outline-color",
		"outline-style",
		"outline-width",
		"text-decoration-color",
		"text-decoration-line",
		"opacity",
		"filter",
		"transform"
	];
	function selector(element) {
		const parts = [];
		for (let node = element; node; node = node.parentElement) {
			let position = 1;
			for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) if (sibling.localName === node.localName) position++;
			parts.push(`${node.localName}:nth-of-type(${position})`);
		}
		return parts.reverse().join(" > ");
	}
	function box(element) {
		const { x, y, width, height } = element.getBoundingClientRect();
		return {
			x,
			y,
			width,
			height
		};
	}
	function fullyClips(rect, style) {
		const inset = /^inset\(([^)]*)\)/.exec(style.clipPath)?.[1];
		if (inset) {
			const values = inset.split(/\s+/).slice(0, 4);
			if (values.every((value) => /^\d+(?:\.\d+)?(?:%|px)?$/.test(value))) {
				const [topValue = "0", rightValue = topValue, bottomValue = topValue, leftValue = rightValue] = values;
				const resolve = (value, length) => value.endsWith("%") ? Number.parseFloat(value) * length / 100 : Number.parseFloat(value);
				const vertical = resolve(topValue, rect.height) + resolve(bottomValue, rect.height);
				const horizontal = resolve(rightValue, rect.width) + resolve(leftValue, rect.width);
				if (vertical >= rect.height || horizontal >= rect.width) return true;
			}
		}
		return /^rect\(\s*0(?:px)?\s*,\s*0(?:px)?\s*,\s*0(?:px)?\s*,\s*0(?:px)?\s*\)$/.test(style.clip);
	}
	function visible(element) {
		for (let node = element; node; node = node.parentElement) {
			const style = getComputedStyle(node);
			if (style.display === "none" || style.contentVisibility === "hidden" || Number(style.opacity) === 0) return false;
			if (fullyClips(node.getBoundingClientRect(), style)) return false;
		}
		if (getComputedStyle(element).visibility !== "visible") return false;
		const rect = element.getBoundingClientRect();
		return rect.width > 0 && rect.height > 0;
	}
	function clippedRect(element) {
		const rect = element.getBoundingClientRect();
		let left = rect.left;
		let right = rect.right;
		let top = rect.top;
		let bottom = rect.bottom;
		for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
			const style = getComputedStyle(ancestor);
			if (!(ancestor instanceof HTMLElement)) continue;
			const bounds = ancestor.getBoundingClientRect();
			if (/(hidden|clip|auto|scroll)/.test(style.overflowX)) {
				left = Math.max(left, bounds.left + ancestor.clientLeft);
				right = Math.min(right, bounds.left + ancestor.clientLeft + ancestor.clientWidth);
			}
			if (/(hidden|clip|auto|scroll)/.test(style.overflowY)) {
				top = Math.max(top, bounds.top + ancestor.clientTop);
				bottom = Math.min(bottom, bounds.top + ancestor.clientTop + ancestor.clientHeight);
			}
		}
		return {
			left,
			right,
			top,
			bottom
		};
	}
	function onScreen(element) {
		if (!visible(element)) return false;
		const rect = clippedRect(element);
		return Math.min(innerWidth, rect.right) > Math.max(0, rect.left) && Math.min(innerHeight, rect.bottom) > Math.max(0, rect.top);
	}
	function separatorPaint(element) {
		const surfaces = [];
		for (const node of [element, ...element.querySelectorAll("*")]) for (const target of [
			node,
			"::before",
			"::after"
		]) {
			const style = getComputedStyle(node, typeof target === "string" ? target : void 0);
			surfaces.push(paintProperties.map((property) => style.getPropertyValue(property)).join("|"));
		}
		return surfaces.join(";");
	}
	function rgba(color) {
		const match = /^rgba?\(\s*([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(color);
		if (!match) return void 0;
		return [
			Number(match[1]),
			Number(match[2]),
			Number(match[3]),
			match[4] === void 0 ? 1 : Number(match[4])
		];
	}
	/** A solid opaque background, without guessing about images or translucent layers. */
	function background(element) {
		for (let node = element; node; node = node.parentElement) {
			const style = getComputedStyle(node);
			if (style.backgroundImage !== "none" || Number(style.opacity) < 1) return void 0;
			const color = rgba(style.backgroundColor);
			if (!color) return void 0;
			if (color[3] === 1) return color;
			if (color[3] !== 0) return void 0;
		}
	}
	function sameColor(a, b) {
		return a.slice(0, 3).every((value, index) => value === b[index]);
	}
	/** Read the rendered scene once. No observer, animation frame, or page data is retained. */
	function inspect(options = {}) {
		const result = {
			measures: {},
			unmeasured: {},
			details: [],
			primary: [],
			primaryDetails: [],
			document: documentId
		};
		const currentSeparators = /* @__PURE__ */ new Map();
		const count = (name) => {
			result.measures[name] = 0;
		};
		const unknown = (name, reason) => {
			delete result.measures[name];
			result.unmeasured[name] = reason;
		};
		const found = (name, element, index, value = 1) => {
			if (result.measures[name] !== void 0) result.measures[name]++;
			result.details.push({
				measure: name,
				index,
				selector: selector(element),
				rect: box(element),
				value
			});
		};
		const overlays = [...document.querySelectorAll("[role=\"menu\"], [role=\"listbox\"], [role=\"dialog\"], [popover]")];
		count("offscreenOverlays");
		overlays.forEach((element, index) => {
			if (!visible(element)) return;
			const clipped = clippedRect(element);
			if (clipped.right <= clipped.left || clipped.bottom <= clipped.top) return;
			const overflow = Math.max(0, -clipped.left, -clipped.top, clipped.right - innerWidth, clipped.bottom - innerHeight);
			if (overflow > 0) found("offscreenOverlays", element, index, overflow);
		});
		count("clippedTextLines");
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		let text;
		let textIndex = 0;
		let inspectedText = false;
		while (text = walker.nextNode()) {
			const parent = text.parentElement;
			if (!parent || !text.textContent?.trim() || !onScreen(parent) || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(parent.tagName)) continue;
			inspectedText = true;
			const index = textIndex++;
			const range = document.createRange();
			range.selectNodeContents(text);
			const lines = [...range.getClientRects()];
			let clipped = false;
			for (let ancestor = parent; ancestor; ancestor = ancestor.parentElement) {
				const style = getComputedStyle(ancestor);
				if (!(ancestor instanceof HTMLElement)) continue;
				if (!/(hidden|clip|auto|scroll)/.test(style.overflowX) && !/(hidden|clip|auto|scroll)/.test(style.overflowY)) continue;
				const bounds = ancestor.getBoundingClientRect();
				const left = bounds.left + ancestor.clientLeft;
				const right = left + ancestor.clientWidth;
				const top = bounds.top + ancestor.clientTop;
				const bottom = top + ancestor.clientHeight;
				const verticalWriting = /^(vertical|sideways)/.test(style.writingMode);
				let sameLineContainer = true;
				for (let node = parent; node && node !== ancestor; node = node.parentElement) if (getComputedStyle(node).display !== "inline") sameLineContainer = false;
				const ellipsis = style.textOverflow.includes("ellipsis") && sameLineContainer && style.display !== "inline";
				const clamp = Number.parseInt(style.getPropertyValue("line-clamp"), 10) > 0 || Number.parseInt(style.getPropertyValue("-webkit-line-clamp"), 10) > 0 && style.display.includes("box") && style.getPropertyValue("-webkit-box-orient") === "vertical";
				const intentionallyHandled = (axis) => ellipsis && axis === "y" === verticalWriting || clamp && axis === "x" === verticalWriting;
				const cut = (line, axis) => {
					const overflow = axis === "x" ? style.overflowX : style.overflowY;
					if (!/(hidden|clip|auto|scroll)/.test(overflow)) return false;
					const start = axis === "x" ? line.left : line.top;
					const end = axis === "x" ? line.right : line.bottom;
					const min = axis === "x" ? left : top;
					const max = axis === "x" ? right : bottom;
					if (!(start < min && end > min || start < max && end > max)) return false;
					if (intentionallyHandled(axis)) return false;
					const clientSize = axis === "x" ? ancestor.clientWidth : ancestor.clientHeight;
					const scrollSize = axis === "x" ? ancestor.scrollWidth : ancestor.scrollHeight;
					const inlineAxis = axis === "y" === verticalWriting;
					if (/^(auto|scroll)$/.test(overflow) && scrollSize > clientSize) {
						const offset = axis === "x" ? ancestor.scrollLeft : ancestor.scrollTop;
						const reverse = axis === "x" ? verticalWriting ? style.writingMode.endsWith("-rl") : style.direction === "rtl" : verticalWriting && style.direction === "rtl";
						const towardStart = reverse ? offset + scrollSize - clientSize : offset;
						const towardEnd = reverse ? -offset : scrollSize - clientSize - offset;
						const revealStart = start >= min || (inlineAxis ? towardStart > 0 : towardStart >= min - start);
						const revealEnd = end <= max || (inlineAxis ? towardEnd > 0 : towardEnd >= end - max);
						if (revealStart && revealEnd && (inlineAxis || end - start <= clientSize)) return false;
					}
					return true;
				};
				if (lines.some((line) => line.width > 0 && line.height > 0 && (cut(line, "x") || cut(line, "y")))) {
					clipped = true;
					break;
				}
			}
			if (clipped) found("clippedTextLines", parent, index);
		}
		if (inspectedText) unknown("clippedTextLines", "text range boxes are not glyph ink; clipping candidates and a clean result require visual verification");
		const separators = [...document.querySelectorAll("[role=\"separator\"]")].filter(onScreen);
		count("invisibleSeparators");
		let unknownPaint = false;
		separators.forEach((element, index) => {
			currentSeparators.set(element, {
				paint: separatorPaint(element),
				hovered: element.matches(":hover")
			});
			const style = getComputedStyle(element);
			const surface = background(element.parentElement);
			const paint = background(element);
			if (!surface || !paint || style.backgroundImage !== "none") {
				unknownPaint = true;
				return;
			}
			let distinct = !sameColor(paint, surface);
			for (const part of [element, ...element.querySelectorAll("*")]) {
				if (!visible(part)) continue;
				const partStyle = getComputedStyle(part);
				const partPaint = background(part);
				if (!partPaint || partStyle.boxShadow !== "none" || partStyle.filter !== "none") {
					unknownPaint = true;
					continue;
				}
				if (!sameColor(partPaint, surface)) distinct = true;
				if ([
					"top",
					"right",
					"bottom",
					"left"
				].some((side) => {
					const width = Number.parseFloat(partStyle.getPropertyValue(`border-${side}-width`));
					const color = rgba(partStyle.getPropertyValue(`border-${side}-color`));
					return width > 0 && color?.[3] === 1 && !sameColor(color, surface);
				})) distinct = true;
			}
			if (!distinct) found("invisibleSeparators", element, index);
		});
		if (unknownPaint) unknown("invisibleSeparators", "a separator's paint or background is not a solid opaque color");
		if (!options.dragged) unknown("stuckSeparatorHover", "no completed separator drag was supplied");
		else if (!separators.length) unknown("stuckSeparatorHover", "no visible separator was found after the drag");
		else if (!options.pointer) unknown("stuckSeparatorHover", "the pointer position after the drag was not supplied");
		else if (!options.previous) unknown("stuckSeparatorHover", "no resting inspection was supplied for comparison");
		else if (options.previous.document !== documentId) unknown("stuckSeparatorHover", "the resting inspection belongs to another document");
		else {
			const restingSeparators = separatorSnapshots.get(options.previous);
			if (!restingSeparators) unknown("stuckSeparatorHover", "the resting inspection has no separator paint snapshot");
			else {
				let unmatched = false;
				let hoveredBaseline = false;
				count("stuckSeparatorHover");
				const pointer = options.pointer;
				separators.forEach((element, index) => {
					const resting = restingSeparators.get(element);
					if (!resting) {
						unmatched = true;
						return;
					}
					if (resting.hovered) {
						hoveredBaseline = true;
						return;
					}
					const rect = element.getBoundingClientRect();
					if ((pointer.x < rect.left || pointer.x >= rect.right || pointer.y < rect.top || pointer.y >= rect.bottom) && resting.paint !== currentSeparators.get(element)?.paint) found("stuckSeparatorHover", element, index);
				});
				if ([...restingSeparators.keys()].some((element) => !currentSeparators.has(element))) unmatched = true;
				if (hoveredBaseline) unknown("stuckSeparatorHover", "a separator was already hovered in the resting inspection");
				else if (unmatched) unknown("stuckSeparatorHover", "a visible separator was not present in the resting inspection");
			}
		}
		separatorSnapshots.set(result, currentSeparators);
		const primary = [...document.querySelectorAll("[data-ouro-feel-primary]")];
		for (const [index, element] of primary.filter(onScreen).entries()) {
			if (!primaryIds.has(element)) primaryIds.set(element, nextPrimaryId++);
			const id = primaryIds.get(element);
			result.primary.push(id);
			result.primaryDetails.push({
				measure: "disappearedPrimaryControls",
				index,
				selector: selector(element),
				rect: box(element),
				value: 1
			});
		}
		if (!options.previous) unknown("disappearedPrimaryControls", "no earlier inspection was supplied");
		else if (options.previous.document !== documentId) unknown("disappearedPrimaryControls", "the earlier inspection belongs to another document");
		else if (!options.previous.primary.length) unknown("disappearedPrimaryControls", "the earlier inspection had no visible marked primary controls");
		else {
			const missing = options.previous.primary.filter((id) => !result.primary.includes(id));
			const added = result.primary.some((id) => !options.previous.primary.includes(id));
			if (missing.length && added) unknown("disappearedPrimaryControls", "marked controls were replaced or added, so their identities cannot be compared");
			else if (missing.some((id) => !options.previous.primaryDetails?.[options.previous.primary.indexOf(id)])) unknown("disappearedPrimaryControls", "the earlier inspection's control locations are unavailable");
			else {
				result.measures.disappearedPrimaryControls = missing.length;
				result.details.push(...missing.map((id) => options.previous.primaryDetails[options.previous.primary.indexOf(id)]));
			}
		}
		const counts = [...document.querySelectorAll("[data-ouro-feel-count]")].filter(visible);
		if (!counts.length) unknown("unformattedLargeCounts", "no visible marked count was found");
		else {
			count("unformattedLargeCounts");
			counts.forEach((element, index) => {
				if (/(?:^|[^\p{N}])\p{N}{4,}(?:$|[^\p{N}])/u.test(element.textContent ?? "")) found("unformattedLargeCounts", element, index);
			});
		}
		return result;
	}
	//#endregion
	//#region feel/probe/probe.ts
	var JUMP_PX = 100;
	var SHIFT_PX = 8;
	var BLANK_PROBES = 5;
	var STRICT_JUMP_PX = 2;
	var INPUT_WINDOW_MS = 300;
	var BLANK_INSET_PX = 40;
	/** A wheel event that has moved nothing after this long, away from the list's ends, is dead input. */
	var DEAD_INPUT_MS = 100;
	var LATE_REFRESHES = 1.5;
	var REFRESH_GAPS = 30;
	var LONG_FRAME_MS = 50;
	var FRAME_60HZ_MS = 16.7;
	var CHROME_SHARE = .25;
	/** Snapshot chrome without putting a whole-page geometry walk in the scroll frame meter. */
	function chromeFindings(panes) {
		const found = [];
		if (panes?.length === 0) return found;
		const styles = /* @__PURE__ */ new Map();
		const styleOf = (element) => {
			let style = styles.get(element);
			if (!style) styles.set(element, style = getComputedStyle(element));
			return style;
		};
		const intersect = (a, b) => {
			const box = {
				left: Math.max(a.left, b.left),
				top: Math.max(a.top, b.top),
				right: Math.min(a.right, b.right),
				bottom: Math.min(a.bottom, b.bottom)
			};
			return box.right > box.left && box.bottom > box.top ? box : void 0;
		};
		const viewport = {
			left: 0,
			top: 0,
			right: innerWidth,
			bottom: innerHeight
		};
		const visible = (element) => {
			if (!element.checkVisibility({
				visibilityProperty: true,
				opacityProperty: true
			})) return false;
			return !element.closest("[inert], [data-base-ui-inert]") && styleOf(element).clipPath !== "inset(50%)";
		};
		const clipped = (element, rect) => {
			let box = intersect(rect, viewport);
			for (let parent = element.parentElement; parent && box; parent = parent.parentElement) {
				const style = styleOf(parent);
				if (style.display === "contents") continue;
				if (style.overflowX === "visible" && style.overflowY === "visible") continue;
				const outer = parent.getBoundingClientRect();
				const bounds = {
					left: style.overflowX === "visible" ? box.left : outer.left + parent.clientLeft,
					right: style.overflowX === "visible" ? box.right : outer.left + parent.clientLeft + parent.clientWidth,
					top: style.overflowY === "visible" ? box.top : outer.top + parent.clientTop,
					bottom: style.overflowY === "visible" ? box.bottom : outer.top + parent.clientTop + parent.clientHeight
				};
				box = intersect(box, bounds);
			}
			return box;
		};
		const path = (element) => {
			if (element === document.documentElement) return "html";
			if (element === document.body) return "body";
			const parts = [];
			for (let node = element; node && node !== document.body; node = node.parentElement) {
				const siblings = node.parentElement ? [...node.parentElement.children].filter((other) => other.tagName === node.tagName) : [node];
				parts.unshift(`${node.localName}:nth-of-type(${siblings.indexOf(node) + 1})`);
			}
			return `body > ${parts.join(" > ")}`;
		};
		const elements = [...document.querySelectorAll("*")];
		const emptyHitArea = (element) => {
			const style = styleOf(element);
			if (!(element instanceof HTMLSpanElement) || style.position !== "absolute" || element.getAttribute("aria-hidden") !== "true" || element.childNodes.length || !element.parentElement?.matches("[role=separator], button, a, input") || style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.backgroundImage !== "none" || style.boxShadow !== "none" || style.filter !== "none" || style.backdropFilter !== "none" || [
				style.borderTopWidth,
				style.borderRightWidth,
				style.borderBottomWidth,
				style.borderLeftWidth
			].some((width) => parseFloat(width) !== 0) || style.outlineStyle !== "none") return false;
			for (const pseudo of ["::before", "::after"]) {
				const content = getComputedStyle(element, pseudo).content;
				if (content !== "none" && content !== "normal") return false;
			}
			return true;
		};
		const chrome = elements.filter((element) => {
			const style = styleOf(element);
			if (![
				"sticky",
				"fixed",
				"absolute"
			].includes(style.position) || !visible(element) || element.matches("[data-ouro$=\"-backdrop\"]")) return false;
			if (style.position === "absolute" && (element.matches("img, svg, input[type=hidden], [role=img], [role=row], [role=listitem], [data-ouro='message'], [data-message-id], [data-bubble]") || element.closest("[data-ouro='avatar']"))) return false;
			if (emptyHitArea(element)) return false;
			const box = clipped(element, element.getBoundingClientRect());
			return box !== void 0 && box.right - box.left > 1 && box.bottom - box.top > 0;
		});
		if (chrome.length === 0) return found;
		const isContext = (element) => {
			const style = styleOf(element);
			return style.position === "fixed" || style.position === "sticky" || style.position !== "static" && style.zIndex !== "auto" || Number(style.opacity) < 1 || style.transform !== "none" || style.filter !== "none" || style.isolation === "isolate";
		};
		const contexts = (element) => {
			const chain = [];
			for (let node = element; node; node = node.parentElement) if (node === element || isContext(node)) chain.unshift(node);
			return chain;
		};
		const inFront = (cover, content, overlap) => {
			const hits = document.elementsFromPoint((overlap.left + overlap.right) / 2, (overlap.top + overlap.bottom) / 2);
			const coverAt = hits.findIndex((hit) => cover === hit || cover.contains(hit));
			const contentAt = hits.findIndex((hit) => !cover.contains(hit) && (content === hit || content.contains(hit)));
			if (coverAt >= 0 && contentAt >= 0) return coverAt < contentAt;
			const a = contexts(cover);
			const b = contexts(content);
			let common;
			while (a.length && b.length && a[0] === b[0]) {
				common = a.shift();
				b.shift();
			}
			const first = a[0] ?? cover;
			const second = b[0] ?? content;
			const az = Number.parseInt(styleOf(first).zIndex) || 0;
			const bz = Number.parseInt(styleOf(second).zIndex) || 0;
			if (az !== bz) return az > bz;
			const positioned = (element) => styleOf(element).position !== "static";
			let shared = first.parentElement;
			while (shared && !shared.contains(second)) shared = shared.parentElement;
			const unit = (element) => {
				if (isContext(element)) return element;
				let result = element;
				for (let parent = element.parentElement; parent && parent !== common && parent !== shared; parent = parent.parentElement) if (positioned(parent)) result = parent;
				return result;
			};
			const au = unit(first);
			const bu = unit(second);
			if (positioned(au) !== positioned(bu)) return positioned(au);
			return Boolean(au.compareDocumentPosition(bu) & Node.DOCUMENT_POSITION_PRECEDING);
		};
		for (const pane of panes ?? elements) {
			const style = styleOf(pane);
			const root = pane === document.scrollingElement;
			if (!root && !/^(auto|scroll|overlay)$/.test(style.overflowY) || pane.scrollHeight <= (root ? viewport.bottom : pane.clientHeight) || !visible(pane)) continue;
			const outer = pane.getBoundingClientRect();
			const view = root ? viewport : clipped(pane, {
				left: outer.left + pane.clientLeft,
				right: outer.left + pane.clientLeft + pane.clientWidth,
				top: outer.top + pane.clientTop,
				bottom: outer.top + pane.clientTop + pane.clientHeight
			});
			if (!view) continue;
			const covers = chrome.flatMap((element) => {
				if (element === pane || element.contains(pane)) return [];
				const popupSelector = "[role=dialog], [role=alertdialog], [role=menu], [role=listbox], [role=tooltip]";
				const popup = element.closest(popupSelector) ?? element.querySelector(popupSelector);
				if (popup && !popup.contains(pane)) return [];
				const box = clipped(element, element.getBoundingClientRect());
				const overlap = box && intersect(box, view);
				return overlap ? [{
					element,
					box: overlap
				}] : [];
			}).filter(({ element, box }) => !chrome.some((ancestor) => {
				if (ancestor === element || !ancestor.contains(element) || ancestor.contains(pane)) return false;
				const bounds = clipped(ancestor, ancestor.getBoundingClientRect());
				return bounds && box.left >= bounds.left && box.right <= bounds.right && box.top >= bounds.top && box.bottom <= bounds.bottom;
			}));
			if (!covers.length) continue;
			const reading = [];
			const walker = document.createTreeWalker(pane, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode(node) {
				const element = node instanceof Element ? node : node.parentElement;
				if (!element || covers.some(({ element: cover }) => cover.contains(element)) || element.matches("script, style, template, textarea, input") || !visible(element)) return NodeFilter.FILTER_REJECT;
				return NodeFilter.FILTER_ACCEPT;
			} });
			const range = document.createRange();
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				const element = node instanceof Element ? node : node.parentElement;
				let boxes = [];
				if (node.nodeType === Node.TEXT_NODE && /\S/.test(node.nodeValue ?? "")) {
					range.selectNodeContents(node);
					boxes = range.getClientRects();
				} else if (node instanceof Element && node.matches("img, svg[role=img], [data-ouro='avatar'], [data-ouro='message'], [data-message-id], [data-bubble]")) boxes = [node.getBoundingClientRect()];
				for (const box of boxes) {
					const shown = clipped(element, box);
					const inside = shown && intersect(shown, view);
					if (inside) reading.push({
						element,
						box: inside,
						raw: box
					});
				}
			}
			if (!reading.length) continue;
			const paneHeightPx = view.bottom - view.top;
			const intervals = covers.map(({ box }) => [box.top, box.bottom]).sort(([a], [b]) => a - b);
			let end = -Infinity;
			let height = 0;
			for (const [top, bottom] of intervals) {
				height += Math.max(0, bottom - Math.max(top, end));
				end = Math.max(end, bottom);
			}
			if (height / paneHeightPx > CHROME_SHARE) found.push({
				measure: "chromeBudgetOver",
				pane: path(pane),
				element: covers.map(({ element }) => path(element)).join(", "),
				paneHeightPx,
				chromeHeightPx: height,
				share: height / paneHeightPx
			});
			const pinnedToPane = (element, edge) => {
				if (!pane.contains(element)) return true;
				const style = styleOf(element);
				if (style.position !== "sticky" || style[edge] !== "0px") return false;
				for (let parent = element.parentElement; parent && parent !== pane; parent = parent.parentElement) if (/^(auto|scroll|overlay|hidden)$/.test(styleOf(parent).overflowY)) return false;
				return true;
			};
			const edgeBand = (edge) => {
				const candidates = covers.filter(({ element, box }) => pinnedToPane(element, edge) && (edge === "top" ? box.top <= view.top : box.bottom >= view.bottom));
				if (!candidates.length) return void 0;
				const boundary = edge === "top" ? Math.min(...candidates.map(({ box }) => box.bottom)) : Math.max(...candidates.map(({ box }) => box.top));
				const clearBoundary = edge === "top" ? Math.max(...candidates.map(({ box }) => box.bottom)) : Math.min(...candidates.map(({ box }) => box.top));
				const intervals = candidates.map(({ box }) => [box.left, box.right]).sort(([a], [b]) => a - b);
				let right = view.left;
				for (const [left, end] of intervals) {
					if (left > right) return void 0;
					right = Math.max(right, end);
				}
				return right >= view.right ? {
					boundary,
					clearBoundary,
					elements: new Set(candidates.map(({ element }) => element))
				} : void 0;
			};
			const topBand = edgeBand("top");
			const bottomBand = edgeBand("bottom");
			const scrollTop = root ? window.scrollY : pane.scrollTop;
			const remaining = Math.max(0, pane.scrollHeight - (root ? viewport.bottom : pane.clientHeight) - scrollTop);
			const scrollsWithPane = (element, raw) => {
				for (let node = element; node && node !== pane; node = node.parentElement) {
					const style = styleOf(node);
					if ([
						"sticky",
						"fixed",
						"absolute"
					].includes(style.position)) return false;
					if (/^(auto|scroll|overlay|hidden|clip)$/.test(style.overflowY)) {
						const top = node.getBoundingClientRect().top + node.clientTop;
						if (raw.top < top || raw.bottom > top + node.clientHeight) return false;
					}
				}
				return pane.contains(element);
			};
			for (const { element: cover, box } of covers) {
				const seen = /* @__PURE__ */ new Set();
				for (const content of reading) {
					if (seen.has(content.element)) continue;
					const overlap = intersect(box, content.box);
					if (!overlap || !inFront(cover, content.element, overlap)) continue;
					if ((topBand?.elements.has(cover) && overlap.bottom <= topBand.boundary || bottomBand?.elements.has(cover) && overlap.top >= bottomBand.boundary) && scrollsWithPane(content.element, content.raw)) {
						const safeTop = topBand?.clearBoundary ?? view.top;
						const safeBottom = bottomBand?.clearBoundary ?? view.bottom;
						if (Math.max(-remaining, safeTop - content.raw.top) <= Math.min(scrollTop, safeBottom - content.raw.bottom)) continue;
					}
					seen.add(content.element);
					found.push({
						measure: "chromeOcclusion",
						pane: path(pane),
						element: path(cover),
						content: path(content.element),
						paneHeightPx,
						overlapWidthPx: overlap.right - overlap.left,
						overlapHeightPx: overlap.bottom - overlap.top
					});
				}
			}
		}
		return found;
	}
	/**
	* The properties and methods that make the engine lay out (Paul Irish's list,
	* https://gist.github.com/paulirish/5d52fb081b3570c81e3a): reading one with a write pending forces a layout.
	*/
	var layoutGetters = [
		[HTMLElement.prototype, "offsetTop"],
		[HTMLElement.prototype, "offsetLeft"],
		[HTMLElement.prototype, "offsetWidth"],
		[HTMLElement.prototype, "offsetHeight"],
		[HTMLElement.prototype, "offsetParent"],
		[HTMLElement.prototype, "innerText"],
		[Element.prototype, "clientTop"],
		[Element.prototype, "clientLeft"],
		[Element.prototype, "clientWidth"],
		[Element.prototype, "clientHeight"],
		[Element.prototype, "scrollTop"],
		[Element.prototype, "scrollLeft"],
		[Element.prototype, "scrollWidth"],
		[Element.prototype, "scrollHeight"]
	];
	var layoutMethods = [
		[Element.prototype, "getBoundingClientRect"],
		[Element.prototype, "getClientRects"],
		[Element.prototype, "scrollIntoView"],
		[HTMLElement.prototype, "focus"],
		[Document.prototype, "elementFromPoint"],
		[Document.prototype, "elementsFromPoint"]
	];
	/** A chat app's frame meter's placeholders: one in view makes a `blankFramesInset` frame. */
	var PLACEHOLDERS = "[data-ouro='skeleton'], [aria-busy='true'] [data-ouro='skeleton']";
	/** The measures from wheel input, from the reader's row, and from frames, for the cross-checks at stop. */
	var INPUT_MEASURES = [
		"deadInput",
		"inputAtEdge",
		"inputNeverMoved",
		"inputToMotionP95Ms",
		"inputToMotionMaxMs",
		"inputToMotionP95Frames",
		"inputToMotionMaxFrames"
	];
	var ANCHOR_MEASURES = [
		"jumps",
		"jumpMaxPx",
		"jumpsStrict",
		"jumpStrictMaxPx",
		"shifts",
		"anchorShiftPx",
		"anchorMovePx"
	];
	var FRAME_MEASURES = [
		"blankFrames",
		"blankFramesInset",
		...ANCHOR_MEASURES
	];
	/** A move of the list under this many px between two frames is none, as the frame meter counts. */
	var MOVE_PX = .5;
	/** The value at the 95th percentile of `values`, which are not empty. */
	function p95(values) {
		const sorted = [...values].sort((a, b) => a - b);
		return sorted[Math.ceil(sorted.length * .95) - 1];
	}
	function install() {
		let motionWatch;
		let motionCase = "";
		prepareChromeTokens();
		/** True while the probe itself reads layout, so its own reads count for nothing. */
		let own = false;
		let watching;
		let pending = false;
		let changedSinceSample = false;
		let added = 0;
		const observer = new MutationObserver((records) => {
			pending = true;
			changedSinceSample = true;
			countAdded(records);
		});
		observer.observe(document, {
			subtree: true,
			childList: true,
			attributes: true,
			characterData: true
		});
		function countAdded(records) {
			if (watching === void 0) return;
			for (const record of records) for (const node of record.addedNodes) {
				if (!(node instanceof Element)) continue;
				if (node.matches(watching.rows)) added += 1;
				added += node.querySelectorAll(watching.rows).length;
			}
		}
		function writePending() {
			const records = observer.takeRecords();
			if (records.length > 0) {
				changedSinceSample = true;
				countAdded(records);
			}
			return pending || records.length > 0;
		}
		let layoutReads = 0;
		let forcedLayouts = 0;
		let readsThisFrame = 0;
		let mostReadsInAFrame = 0;
		function read() {
			if (own || watching === void 0) return;
			layoutReads += 1;
			readsThisFrame += 1;
			if (writePending()) {
				forcedLayouts += 1;
				pending = false;
			}
		}
		for (const [target, name] of layoutGetters) {
			const descriptor = Object.getOwnPropertyDescriptor(target, name);
			if (descriptor?.get === void 0) continue;
			const get = descriptor.get;
			Object.defineProperty(target, name, {
				...descriptor,
				get() {
					read();
					return get.call(this);
				}
			});
		}
		for (const [target, name] of layoutMethods) {
			const host = target;
			const original = host[name];
			if (typeof original !== "function") continue;
			host[name] = function(...args) {
				read();
				return original.apply(this, args);
			};
		}
		/** Runs `fn` as the probe, whose reads count for nothing. */
		function quietly(fn) {
			own = true;
			try {
				return fn();
			} finally {
				own = false;
			}
		}
		/**
		* The list being watched now: a selector finds it again, as the page may have put another in its place. A list taken off the
		* page is none, however it was given.
		*/
		function listOf(options) {
			if (typeof options.scroller === "string") return document.querySelector(options.scroller);
			return options.scroller.isConnected ? options.scroller : null;
		}
		const wheels = [];
		/** Input to motion is worked out when the case stops, from every wheel turn and frame, as the frame meter works it out. */
		const turns = [];
		const seen = [];
		addEventListener("wheel", (event) => {
			if (watching === void 0) return;
			const list = listOf(watching);
			const page = event.deltaMode === 2 && list !== null ? quietly(() => list.clientHeight) : 1;
			const deltaY = event.deltaY * (event.deltaMode === 1 ? 16 : page);
			inputSinceSample += deltaY;
			wheelInputs += 1;
			const now = performance.now();
			const at = event.timeStamp > 0 && event.timeStamp <= now + 1 ? event.timeStamp : now;
			wheels.push({
				at,
				deltaY
			});
			if (deltaY !== 0) turns.push({
				at,
				direction: Math.sign(deltaY)
			});
		}, {
			capture: true,
			passive: true
		});
		addEventListener("scroll", (event) => {
			const target = event.target;
			if (watching === void 0 || frames === 0 || !(target instanceof Element)) return;
			if (typeof watching.scroller === "string" ? target.matches(watching.scroller) : target === watching.scroller) listScrolls += 1;
		}, {
			capture: true,
			passive: true
		});
		const afterPaint = new MessageChannel();
		const paintWaiters = [];
		let lastFrameAt = 0;
		let longestFrame = 0;
		let frames = 0;
		/** The input's own movement since the last sample, in px down: wheel deltas and scripted scrolls. */
		let inputSinceSample = 0;
		let anchor;
		let anchorTop = 0;
		let jumps = 0;
		let jumpMaxPx = 0;
		let jumpsStrict = 0;
		let jumpStrictMaxPx = 0;
		let shifts = 0;
		let anchorShiftPx = 0;
		let drift = 0;
		let anchorMovePx = 0;
		let blankFrames = 0;
		let blankFramesInset = 0;
		let wheelInputs = 0;
		let quietFrames = 0;
		/** For the cross-checks at stop: the list's scroll events, frames that held a row, and frames that followed the reader's row. */
		let listScrolls = 0;
		let rowFrames = 0;
		let anchored = 0;
		/** The gaps between frames while watching, and how long each wheel event took to move the list, in ms and in frames. */
		const gaps = [];
		let looping = false;
		function loop() {
			if (looping) return;
			looping = true;
			lastFrameAt = 0;
			requestAnimationFrame(frame);
		}
		function frame(at) {
			if (lastFrameAt > 0 && watching !== void 0) {
				longestFrame = Math.max(longestFrame, at - lastFrameAt);
				gaps.push(at - lastFrameAt);
			}
			lastFrameAt = at;
			if (watching !== void 0) quietly(sampleLabelFrame);
			afterPaint.port2.postMessage(at);
			if (watching !== void 0 || paintWaiters.length > 0) requestAnimationFrame(frame);
			else looping = false;
		}
		afterPaint.port1.onmessage = (event) => {
			writePending();
			pending = false;
			const changed = changedSinceSample;
			changedSinceSample = false;
			let moved = false;
			if (watching !== void 0) {
				const options = watching;
				frames += 1;
				mostReadsInAFrame = Math.max(mostReadsInAFrame, readsThisFrame);
				readsThisFrame = 0;
				moved = quietly(() => sample(options, event.data));
			}
			quietFrames = changed || moved ? 0 : quietFrames + 1;
			for (const resolve of paintWaiters.splice(0)) resolve();
		};
		/** Every row and its box. */
		function allRowBoxes(found) {
			return [...found].map((row) => [row, row.getBoundingClientRect()]);
		}
		/**
		* The rows in the list's view and their boxes, read once a frame. Every measure reads only the rows in view (the anchor
		* reads its own box when it has left it), so the probe reads those and not every row the list holds, which was most of
		* its cost a frame (ourostack/ouro-ui#2107). Rows follow the list's direction in document order, down or up (a list
		* drawn bottom to top), so a binary search finds the first in view. A row that draws nothing (display: none) has no
		* place to search by, and a view with no row in it is what the blank-frame measure needs to see, so either reads every
		* row, as before.
		*/
		function rowBoxes(list, rows, box) {
			const found = list.querySelectorAll(rows);
			const count = found.length;
			if (count < 2) return allRowBoxes(found);
			const boxes = /* @__PURE__ */ new Map();
			const rectAt = (index) => {
				let rect = boxes.get(index);
				if (rect === void 0) boxes.set(index, rect = found[index].getBoundingClientRect());
				return rect;
			};
			const drawsNothing = (rect) => rect.width === 0 && rect.height === 0;
			const down = rectAt(0).top <= rectAt(count - 1).top;
			const at = (place) => down ? place : count - 1 - place;
			let low = 0;
			let high = count;
			while (low < high) {
				const middle = low + high >> 1;
				const rect = rectAt(at(middle));
				if (drawsNothing(rect)) return allRowBoxes(found);
				if (rect.bottom < box.top) low = middle + 1;
				else high = middle;
			}
			const seen = [];
			for (let place = low; place < count; place++) {
				const rect = rectAt(at(place));
				if (drawsNothing(rect)) return allRowBoxes(found);
				if (rect.top > box.bottom) break;
				seen.push([found[at(place)], rect]);
			}
			return seen.length > 0 ? seen : allRowBoxes(found);
		}
		/** The row nearest the middle of the list's view, and its top in the view. */
		function middleRow(rows, box) {
			const middle = box.top + box.height / 2;
			let best;
			let distance = Infinity;
			for (const [row, rect] of rows) {
				if (rect.bottom < box.top || rect.top > box.bottom) continue;
				const away = Math.abs((rect.top + rect.bottom) / 2 - middle);
				if (away < distance) [best, distance] = [[row, rect.top - box.top], away];
			}
			return best;
		}
		/** Measures the frame just painted; true when the reader's row moved. A frame with no list in the page is a blank one. */
		function sample(options, frameAt) {
			const list = listOf(options);
			if (list === null) {
				blankFramesInset += 1;
				seen.push({
					at: frameAt,
					read: performance.now(),
					top: 0,
					max: 0
				});
				anchor = void 0;
				inputSinceSample = 0;
				return false;
			}
			const box = list.getBoundingClientRect();
			const rows = rowBoxes(list, options.rows, box);
			if (rows.length > 0) rowFrames += 1;
			const boxOf = new Map(rows);
			const now = performance.now();
			const recent = wheels.filter((wheel) => now - wheel.at <= INPUT_WINDOW_MS);
			const recentInput = recent.reduce((sum, wheel) => sum + wheel.deltaY, 0);
			let moved = false;
			const name = options.rowId ?? "id";
			const named = anchor?.getAttribute(name);
			const sameName = (row) => row.getAttribute(name) === named;
			const followed = anchor?.isConnected ? anchor : named ? rows.find(([row]) => sameName(row))?.[0] ?? Array.from(list.querySelectorAll(options.rows)).find(sameName) : void 0;
			if (followed !== void 0) {
				anchored += 1;
				const move = (boxOf.get(followed) ?? followed.getBoundingClientRect()).top - box.top - anchorTop;
				moved = move !== 0;
				const net = move + inputSinceSample;
				if (Math.abs(net) >= JUMP_PX) {
					jumps += 1;
					jumpMaxPx = Math.max(jumpMaxPx, Math.abs(net));
					anchorShiftPx += Math.abs(net);
				}
				const summed = recent.reduce((sum, wheel) => sum + Math.abs(wheel.deltaY), 0) + Math.abs(inputSinceSample - recentInput);
				const direction = Math.sign(recentInput || inputSinceSample);
				if (Math.abs(move) > STRICT_JUMP_PX && (summed === 0 || direction !== 0 && Math.sign(move) === direction || Math.abs(move) > summed)) {
					jumpsStrict += 1;
					jumpStrictMaxPx = Math.max(jumpStrictMaxPx, Math.abs(move));
				}
				if (Math.abs(net) >= SHIFT_PX) shifts += 1;
				drift += net;
				anchorMovePx = Math.max(anchorMovePx, Math.abs(drift));
			}
			inputSinceSample = 0;
			const next = middleRow(rows, box);
			anchor = next?.[0];
			anchorTop = next?.[1] ?? 0;
			seen.push({
				at: frameAt,
				read: performance.now(),
				top: list.scrollTop,
				max: list.scrollHeight - list.clientHeight
			});
			const keep = wheels.filter((wheel) => now - wheel.at <= INPUT_WINDOW_MS);
			wheels.length = 0;
			wheels.push(...keep);
			const inTop = box.top + BLANK_INSET_PX;
			const inBottom = box.bottom - BLANK_INSET_PX;
			const content = rows.some(([, rect]) => rect.height > 0 && rect.bottom > inTop && rect.top < inBottom);
			const placeholder = [...list.querySelectorAll(options.skeleton ?? PLACEHOLDERS)].some((element) => {
				const rect = element.getBoundingClientRect();
				return rect.height > 0 && rect.bottom > box.top && rect.top < box.bottom;
			});
			if (!content || placeholder) blankFramesInset += 1;
			if (rows.length > 0) {
				const x = box.left + box.width / 2;
				let blank = true;
				for (let probe = 1; probe <= BLANK_PROBES && blank; probe++) {
					const y = box.top + box.height * probe / 6;
					blank = !rows.some(([, rect]) => rect.width > 0 && rect.left <= x && x < rect.right && rect.top <= y && y < rect.bottom);
				}
				if (blank) blankFrames += 1;
			}
			return moved;
		}
		/** The frame meter's late and long frames; the refresh and late frames only once there are enough gaps to tell the refresh. */
		function frameTimes() {
			const measures = {
				longFrames: gaps.filter((gap) => gap > LONG_FRAME_MS).length,
				over16Share: gaps.length === 0 ? 0 : Math.round(gaps.filter((gap) => gap > FRAME_60HZ_MS).length / gaps.length * 1e3) / 1e3
			};
			if (gaps.length >= REFRESH_GAPS) {
				const refresh = [...gaps].sort((a, b) => a - b)[Math.ceil(gaps.length / 2) - 1];
				measures.refreshMs = Math.round(refresh * 10) / 10;
				measures.lateFrames = gaps.filter((gap) => gap >= LATE_REFRESHES * refresh).length;
			}
			return measures;
		}
		/**
		* Input to motion and dead input, worked out as the frame meter works them out. Each wheel turn is timed from its own time to
		* the start of the first frame, from the first that began after it, whose scroll moved its way from the frame before: at the
		* 95th percentile and at most, in ms and in frames counted from that first frame. One that never moved the list counts until the
		* last frame in ms, and as never in frames, which leaves the frames out once it reaches them. One no frame began after counts
		* in none, and one at the end of the list it turned toward, in the frame before, counts only as `inputAtEdge`. Dead input
		* moved the list 100 ms or more after it came, or never.
		*/
		function inputToMotion() {
			const ms = [];
			const counted = [];
			let inputAtEdge = 0;
			let inputNeverMoved = 0;
			let dead = 0;
			for (const turn of turns) {
				const first = seen.findIndex((frame) => frame.at >= turn.at);
				if (first < 0) continue;
				let sampled = first - 1;
				while (sampled > 0 && seen[sampled].read > turn.at) sampled -= 1;
				const before = seen[Math.max(0, sampled)] ?? seen[first];
				if (turn.direction < 0 && before.top <= MOVE_PX || turn.direction > 0 && before.top >= before.max - MOVE_PX) {
					inputAtEdge += 1;
					continue;
				}
				let moved = -1;
				for (let index = Math.max(1, sampled + 1); index < seen.length && moved < 0; index++) {
					const step = seen[index].top - (seen[index - 1] ?? before).top;
					if (Math.sign(step) === turn.direction && Math.abs(step) >= MOVE_PX) moved = index;
				}
				const took = Math.max(0, seen[moved < 0 ? seen.length - 1 : moved].at - turn.at);
				ms.push(took);
				counted.push(moved < 0 ? Infinity : Math.max(1, moved - first + 1));
				if (moved < 0) inputNeverMoved += 1;
				if (moved < 0 || took >= DEAD_INPUT_MS) dead += 1;
			}
			const measures = {
				inputNeverMoved,
				inputAtEdge
			};
			if (ms.length === 0) return [
				measures,
				dead,
				inputAtEdge
			];
			measures.inputToMotionP95Ms = Math.round(p95(ms));
			measures.inputToMotionMaxMs = Math.round(Math.max(...ms));
			if (p95(counted) !== Infinity) measures.inputToMotionP95Frames = p95(counted);
			if (Math.max(...counted) !== Infinity) measures.inputToMotionMaxFrames = Math.max(...counted);
			return [
				measures,
				dead,
				ms.length + inputAtEdge
			];
		}
		/**
		* The measures whose source saw nothing, checked against a second source, with why: each is left out of the measures and named
		* here, so a source that sees nothing reads as unmeasured, never as 0. The wheel measures need a wheel event a frame began after,
		* and frames that read the list move when its scroll events say it did; the jump measures need the reader's row followed from one
		* frame to the next; the first gate's blank frames need a frame that held a row; and every frame measure needs a frame.
		*/
		function blindSources(judged) {
			const unmeasured = {};
			const mark = (names, why) => {
				for (const name of names) unmeasured[name] ??= why;
			};
			if (frames === 0) mark(FRAME_MEASURES, "no frame was sampled");
			const moved = seen.some((frame, index) => index > 0 && Math.abs(frame.top - seen[index - 1].top) >= MOVE_PX);
			if (turns.length === 0) mark(INPUT_MEASURES, `no wheel event reached the probe${listScrolls > 0 ? `, though the list scrolled (${listScrolls} scroll events)` : ""}`);
			else if (judged === 0) mark(INPUT_MEASURES, "no frame began after a wheel event");
			else if (listScrolls > 0 && !moved) mark(INPUT_MEASURES, `the list scrolled (${listScrolls} scroll events), but no frame the probe sampled read it move`);
			if (anchored === 0) mark(ANCHOR_MEASURES, "the reader's row was never followed from one frame to the next: rows matched no row in view");
			if (rowFrames === 0) mark(["blankFrames"], "no frame held a row that rows matched");
			return unmeasured;
		}
		let inspectionOptions;
		const feel = {
			version: 1,
			watchMotion(options) {
				motionWatch?.stop();
				motionWatch = createMotionProbe(options);
				motionCase = options.case;
			},
			stopMotion(settled) {
				if (!motionWatch) throw new Error("Ouro Feel: call watchMotion before stopMotion.");
				const observed = motionWatch.stop();
				motionWatch = void 0;
				return {
					case: motionCase,
					settled,
					userAgent: navigator.userAgent,
					...observed
				};
			},
			inspect(options) {
				inspectionOptions = options;
				return quietly(() => inspect(options));
			},
			watch(options) {
				inspectionOptions = void 0;
				resetLabelFrames();
				watching = options;
				layoutReads = forcedLayouts = readsThisFrame = mostReadsInAFrame = 0;
				jumps = jumpMaxPx = jumpsStrict = jumpStrictMaxPx = shifts = anchorShiftPx = drift = anchorMovePx = 0;
				blankFrames = blankFramesInset = wheelInputs = frames = added = 0;
				longestFrame = 0;
				gaps.length = turns.length = 0;
				listScrolls = rowFrames = anchored = 0;
				inputSinceSample = 0;
				wheels.length = 0;
				const list = listOf(options);
				const start = list === null ? void 0 : quietly(() => {
					const box = list.getBoundingClientRect();
					return middleRow(rowBoxes(list, options.rows, box), box);
				});
				const [top, max] = list === null ? [0, 0] : quietly(() => [list.scrollTop, list.scrollHeight - list.clientHeight]);
				seen.length = 0;
				seen.push({
					at: -Infinity,
					read: -Infinity,
					top,
					max
				});
				anchor = start?.[0];
				anchorTop = start?.[1] ?? 0;
				writePending();
				pending = false;
				loop();
			},
			inputMoved(px) {
				inputSinceSample += px;
			},
			painted() {
				const done = new Promise((resolve) => paintWaiters.push(resolve));
				loop();
				return done;
			},
			layoutStability() {
				if (window.ouroFeelLayoutStability === void 0) throw new Error("Ouro Feel: the layout-stability sampler is missing from this probe.");
				return window.ouroFeelLayoutStability({
					painted: () => feel.painted(),
					quietly: (fn) => quietly(fn)
				});
			},
			async rest(frameCount = 30, timeoutMs = 15e3) {
				const deadline = performance.now() + timeoutMs;
				quietFrames = 0;
				while (quietFrames < frameCount) {
					if (performance.now() > deadline) return false;
					await feel.painted();
				}
				return true;
			},
			stop(settled) {
				const [motion, deadInput, judged] = inputToMotion();
				const chrome = quietly(measureChrome);
				const readingChrome = quietly(chromeFindings);
				const result = {
					case: watching?.case ?? "",
					settled,
					measures: {
						frames,
						blankFrames,
						blankFramesInset,
						jumps,
						jumpMaxPx: Math.round(jumpMaxPx * 10) / 10,
						jumpsStrict,
						jumpStrictMaxPx: Math.round(jumpStrictMaxPx * 10) / 10,
						shifts,
						anchorShiftPx: Math.round(anchorShiftPx),
						anchorMovePx: Math.round(anchorMovePx * 10) / 10,
						deadInput,
						wheelInputs,
						forcedLayouts,
						layoutReads,
						layoutReadsPerFrame: mostReadsInAFrame,
						rowsMounted: added,
						longestFrameMs: Math.round(longestFrame),
						...frameTimes(),
						...motion,
						...chrome.measures,
						chromeBudgetOver: readingChrome.filter((finding) => finding.measure === "chromeBudgetOver").length,
						chromeOcclusion: readingChrome.filter((finding) => finding.measure === "chromeOcclusion").length
					},
					chrome: readingChrome,
					evidence: chrome.evidence,
					evidenceOmitted: chrome.omitted,
					userAgent: navigator.userAgent
				};
				const unmeasured = blindSources(judged);
				const inspection = quietly(() => inspect(inspectionOptions));
				inspectionOptions = void 0;
				Object.assign(result.measures, inspection.measures);
				Object.assign(unmeasured, inspection.unmeasured);
				if (inspection.details.length > 0) result.details = inspection.details;
				for (const name of Object.keys(unmeasured)) delete result.measures[name];
				if (Object.keys(unmeasured).length > 0) result.unmeasured = unmeasured;
				watching = void 0;
				return result;
			},
			async run(name) {
				if (document.readyState !== "complete") await new Promise((resolve) => addEventListener("load", resolve, { once: true }));
				const run = window.ouroFeelCases?.[name];
				if (run === void 0) throw new Error(`Ouro Feel: this page defines no case "${name}". It defines: ${Object.keys(window.ouroFeelCases ?? {}).join(", ") || "none"}.`);
				return JSON.stringify(await run(feel));
			}
		};
		return feel;
	}
	/**
	* The least time between two polls that found no command. A service that answers at once when it has none would otherwise have
	* the page ask again without pause, which keeps the page busy and changes what it measures.
	*/
	var POLL_FLOOR_MS = 1e3;
	/** Takes commands from the runner at `base` until it stops answering. */
	async function bridge(feel, base) {
		const post = (path, body) => fetch(new URL(path, base), {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body)
		});
		await post("hello", { userAgent: navigator.userAgent });
		for (;;) {
			let command;
			try {
				const asked = performance.now();
				const response = await fetch(new URL("next", base), { cache: "no-store" });
				if (response.status === 204) {
					const waited = performance.now() - asked;
					if (waited < POLL_FLOOR_MS) await new Promise((resume) => setTimeout(resume, POLL_FLOOR_MS - waited));
					continue;
				}
				if (!response.ok) return;
				command = await response.json();
			} catch {
				return;
			}
			let reply;
			try {
				if (command.type === "run") reply = {
					ok: true,
					result: JSON.parse(await feel.run(command.case))
				};
				else if (command.type === "call") {
					if (document.readyState !== "complete") await new Promise((resume) => window.addEventListener("load", resume, { once: true }));
					const call = window.ouroFeelCalls?.[command.name];
					if (call === void 0) throw new Error(`Ouro Feel: this page defines no call "${command.name}".`);
					reply = {
						ok: true,
						value: await call(...command.args)
					};
				} else {
					document.title = command.title;
					await feel.painted();
					reply = { ok: true };
				}
			} catch (error) {
				reply = {
					ok: false,
					error: String(error)
				};
			}
			await post("result", {
				id: command.id,
				...reply
			});
		}
	}
	var base = document.currentScript?.dataset.ouroFeelBridge;
	if (window.ouroFeel === void 0) {
		window.ouroFeel = install();
		if (base) bridge(window.ouroFeel, new URL(base, location.href).href);
	}
	//#endregion
})();
