window.__ModuleLoader__.load({
	id: 'dshm-composer-toolbar',
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

		/**
		 * dshm-composer-toolbar —— 输入卡底部工具行整理（样式 + 轻量布局归一 + 菜单贡献）。
		 *
		 * 设计原则：
		 *   · 不读、不依赖其它插件内部的 DOM 结构来定位关键位置；工具行用核心的
		 *     [data-composer-card] + 行首 ＋ 按钮（aria-haspopup="listbox"）定位，
		 *     旧版「续写按钮」只作为最早一级的可选锚点，缺失时自动回退。
		 *   · 三个迁入菜单的控件（提取表格 / 扫描文档 / AgentTeams）通过官方
		 *     ctx.commandUi.register 提供菜单项，点击时选择器触发原按钮。
		 *   · 所有副作用都挂在 ctx.effect 上，卸载时清理。
		 */

		const STYLE_ID = 'dshm-composer-toolbar-style';
		const ROW_FALLBACK = '[data-composer-card] > div:last-child, [data-composer-card] [data-dshm-toolbar-row]';
		const NARROW = 460;

		const MOVED_TO_MENU = [
			{ selectors: ['#dshm-scan-sheet'], labels: ['提取表格'], name: 'dshm-scan-sheet', label: '提取表格', description: '从图片 / PDF 里提取表格' },
			{ selectors: ['#dshm-scan-doc'], labels: ['扫描文档'], name: 'dshm-scan-doc', label: '扫描文档', description: '扫描并读取文档内容' },
			{ selectors: ['[data-agent-teams-composer-toggle]'], labels: ['AgentTeams'], name: 'dshm-agent-teams-panel', label: 'AgentTeams', description: '打开团队控制台' },
		];

		const CSS = [
			/* 工具行：允许换行、左对齐、统一 6px 节奏（兜底，主要靠 applyLayout 的内联样式） */
			ROW_FALLBACK + '{display:flex!important;flex-wrap:wrap!important;align-items:center!important;' +
				'align-content:center!important;justify-content:flex-start!important;gap:6px!important;' +
				'padding:4px 6px 8px!important;box-sizing:border-box!important;min-width:0!important;' +
				'max-width:100%!important;overflow-x:visible!important}',
			'[data-composer-card] [data-dshm-toolbar-row] > div{flex-wrap:wrap!important;gap:6px!important;' +
				'min-width:0!important;align-items:center!important}',
			'[data-composer-card] [data-dshm-toolbar-row] > div:last-child{margin-left:auto!important;' +
				'flex:0 0 auto!important;flex-wrap:nowrap!important}',
			'[data-composer-card] button[title="提问引导"]{padding:0 2px!important;gap:2px!important;' +
				'min-width:0!important;flex:0 1 auto!important}',
			'@media (max-width:' + NARROW + 'px){' +
				'[data-composer-card] button[title="提问引导"]{padding:0!important;gap:0!important;max-width:56px!important}' +
				'}',
			/* 迁入菜单的原控件：即使 JS 没跑到，也先用稳定属性兜底隐藏 */
			'#dshm-scan-sheet,#dshm-scan-doc,[data-agent-teams-composer-toggle]{display:none!important}',
		].join('\n');

		const HIDDEN_WORDS = ['提问引导', '模糊时', '模糊', '关闭', '开启', '开'];

		function ensureStyle() {
			if (typeof document === 'undefined') return function () {};
			const existing = document.getElementById(STYLE_ID);
			if (existing !== null) return function () {};
			const style = document.createElement('style');
			style.id = STYLE_ID;
			style.setAttribute('data-plugin', 'dshm-composer-toolbar');
			style.textContent = CSS;
			document.head.appendChild(style);
			return function () {
				style.remove();
			};
		}

		/** 点击被隐藏的原按钮（保持它们自己的行为，不重写业务）。 */
		function clickMoved(item) {
			try {
				const card = document.querySelector('[data-composer-card]');
				const el = findMovedControl(item, card) || document.querySelector(item.selectors[0]);
				if (el !== null && typeof el.click === 'function') {
					el.click();
					return true;
				}
			} catch (failure) {}
			return false;
		}

		/**
		 * 找一个被迁入菜单的原控件：先用稳定的 id/data 属性（卡内优先，其次全页），
		 * 找不到时再按标题/aria-label/文字匹配卡片内的按钮（不碰 + 菜单弹层）。
		 * 这样 core/DSHM 换 id 或把按钮从卡片挪到外层时，仍能识别出来。
		 */
		function findMovedControl(item, card) {
			for (const selector of item.selectors) {
				const inCard = card !== null && card.querySelector(selector);
				if (inCard) return inCard;
				const global = document.querySelector(selector);
				if (global !== null) return global;
			}
			if (card === null || typeof card.querySelectorAll !== 'function') return null;
			const nodes = card.querySelectorAll('button, [role="button"]');
			for (const node of nodes) {
				if (node.closest && node.closest('[data-composer-overlay]') !== null) continue;
				const text = [
					node.getAttribute('title') || '',
					node.getAttribute('aria-label') || '',
					node.textContent || '',
				].join(' ');
				if (item.labels.some(function (label) { return text.indexOf(label) >= 0; })) return node;
			}
			return null;
		}

		/** 把迁入菜单的三个控件从工具行藏起来（每次 applyLayout 重放，抗重渲染）。 */
		function hideMoved(card) {
			MOVED_TO_MENU.forEach(function (item) {
				const el = findMovedControl(item, card);
				if (el !== null) el.style.display = 'none';
			});
		}

		/** 把工具行归一（间距 / 换行 / 贴右 / 胶囊收敛）。找不到就什么都不做。 */
		function applyLayout() {
			try {
				const card = document.querySelector('[data-composer-card]');
				if (card === null) return;
				hideMoved(card);
				/*
				 * 0.3.0-rc.2 起 dshmarket 的 client-only shim 可能没挂，续写按钮会消失；
				 * 因此不能只依赖续写按钮。依次尝试：已标记行 → 续写按钮 → 行首 ＋ 按钮 →
				 * 卡片最后一个带按钮的直接子节点。
				 */
				const cardRow = card.querySelector('[data-dshm-toolbar-row]');
				let row = cardRow;
				if (row === null) {
					const seed =
						card.querySelector('[data-dshm-smart-continue-v2]') ||
						card.querySelector('button[title*="续写"]') ||
						card.querySelector('button[aria-label*="续写"]') ||
						card.querySelector('button[aria-haspopup="listbox"]');
					if (seed !== null) {
						row = seed;
						while (row !== null && row.parentElement !== null && row.parentElement !== card) row = row.parentElement;
					}
					if (row === null) {
						const kids = Array.from(card.children).filter(function (el) { return el.querySelector && el.querySelector('button'); });
						row = kids.length > 0 ? kids[kids.length - 1] : null;
					}
				}
				if (row === null) return;

				row.setAttribute('data-dshm-toolbar-row', '1');
				row.style.display = 'flex';
				row.style.flexWrap = 'wrap';
				row.style.alignItems = 'center';
				row.style.alignContent = 'center';
				row.style.gap = '6px';
				row.style.padding = '4px 6px 8px';
				row.style.boxSizing = 'border-box';
				row.style.minWidth = '0';
				row.style.maxWidth = '100%';
				row.style.overflowX = 'visible';

				const children = Array.from(row.children);
				children.forEach(function (child) {
					child.style.minWidth = '0';
					child.style.flex = '0 1 auto';
					child.style.flexWrap = 'wrap';
					child.style.alignItems = 'center';
					child.style.gap = '6px';
				});
				const right = children[children.length - 1];
				if (right !== undefined) {
					right.style.marginLeft = 'auto';
					right.style.flex = '0 0 auto';
					right.style.flexWrap = 'nowrap';
				}

				/* 提问引导：只留状态圆点与齿轮，隐藏「提问引导 / 模糊时 / 开 / 关闭」这些字 */
				const buttons = Array.from(row.querySelectorAll('button'));
				const pill = buttons.find(function (button) {
					const title = String(button.getAttribute('title') || '') + String(button.getAttribute('aria-label') || '');
					return title.indexOf('提问引导') >= 0 || String(button.textContent || '').indexOf('提问引导') >= 0;
				});
				if (pill !== undefined) {
					pill.style.padding = '0 2px';
					pill.style.gap = '2px';
					pill.style.minWidth = '0';
					pill.style.flex = '0 1 auto';
					pill.style.maxWidth = '64px';
					pill.style.overflow = 'hidden';
					Array.from(pill.querySelectorAll('span')).forEach(function (span) {
						const text = String(span.textContent || '').trim();
						if (text === '') return;
						if (HIDDEN_WORDS.some(function (word) { return text.indexOf(word) >= 0; })) {
							span.style.display = 'none';
						}
					});
				}
			} catch (failure) {
				/* 布局归一失败不影响输入栏 */
			}
		}

		/** 注册三个客户端命令贡献项：＋ 菜单 / 「/」列表里可见，点中即触发原按钮。 */
		function registerMenuCommands(ctx) {
			ctx.inject(['commandUi'], function (scope) {
				const commandUi = scope.commandUi;
				if (commandUi === undefined || typeof commandUi.register !== 'function') return;
				scope.effect(function () {
					const disposers = [];
					MOVED_TO_MENU.forEach(function (item) {
						try {
							disposers.push(commandUi.register({
								name: item.name,
								label: function () { return item.label; },
								description: function () { return item.description; },
								available: function () {
									return findMovedControl(item, document.querySelector('[data-composer-card]')) !== null;
								},
								ui: {
									kind: 'action',
									run: function () { clickMoved(item); },
								},
							}));
						} catch (failure) {
							/* 重名等注册失败不影响其它项 */
						}
					});
					return function () {
						disposers.forEach(function (dispose) {
							try { dispose(); } catch (failure) {}
						});
					};
				}, 'dshm-composer-toolbar: menu commands');
			});
		}

		function apply(ctx) {
			/* 单实例守卫：同一页面只跑一份。 */
			if (window.__dshmComposerToolbarApplied === true) return;
			window.__dshmComposerToolbarApplied = true;
			ctx.effect(function () {
				const disposeStyle = ensureStyle();
				applyLayout();
				const timer = window.setInterval(applyLayout, 1000);
				const onResize = function () { applyLayout(); };
				window.addEventListener('resize', onResize);
				if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
				return function () {
					window.clearInterval(timer);
					window.removeEventListener('resize', onResize);
					if (window.visualViewport) window.visualViewport.removeEventListener('resize', onResize);
					disposeStyle();
					window.__dshmComposerToolbarApplied = false;
				};
			}, 'dshm-composer-toolbar: styles + layout');
			registerMenuCommands(ctx);
		}

		const inject = [];
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
