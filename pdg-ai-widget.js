(() => {
  'use strict';
  // Public customer documents only. Never mount inside another chat or a nested frame.
  if (window.self !== window.top || /^\/(?:admin(?:[-/]|$)|setup-admin|api\/|ai-chat(?:\.html|\/|$))/.test(location.pathname)) return;
  if (document.getElementById('pdg-ai-chat-link')) return;
  document.body.insertAdjacentHTML('beforeend', "<a id=\"pdg-ai-chat-link\" href=\"/ai-chat.html?v=global-20270101\" aria-label=\"Отвори PDG AI чат\" title=\"PDG AI асистент\" aria-haspopup=\"dialog\" aria-controls=\"pdg-ai-chat-panel\" aria-expanded=\"false\"><img src=\"/assets/pdg-ai-launcher.webp\" width=\"68\" height=\"68\" alt=\"\"></a>\r\n<dialog id=\"pdg-ai-chat-panel\" aria-labelledby=\"pdg-ai-chat-title\">\r\n  <div class=\"pdg-ai-head\">\r\n    <img class=\"pdg-ai-avatar\" src=\"/assets/pdg-ai-launcher.webp\" width=\"44\" height=\"44\" alt=\"\">\r\n    <div class=\"pdg-ai-heading\"><strong id=\"pdg-ai-chat-title\">PDG AI</strong><span class=\"pdg-ai-sub\">Асистент на PDG Systems</span></div>\r\n    <button id=\"pdg-ai-chat-guide\" class=\"pdg-ai-control\" type=\"button\" aria-controls=\"pdg-ai-guide\" aria-expanded=\"false\">Помощ</button>\r\n    <button id=\"pdg-ai-chat-close\" class=\"pdg-ai-control\" type=\"button\" aria-label=\"Затвори AI чата\">×</button>\r\n  </div>\r\n  <iframe id=\"pdg-ai-chat-frame\" title=\"Разговор с PDG AI\"></iframe>\r\n  <div id=\"pdg-ai-guide\" hidden></div>\r\n</dialog>");
  const launch = document.getElementById('pdg-ai-chat-link');
  const panel = document.getElementById('pdg-ai-chat-panel');
  const frame = document.getElementById('pdg-ai-chat-frame');
  const close = document.getElementById('pdg-ai-chat-close');
  const guide = document.getElementById('pdg-ai-chat-guide');
  const guideView = document.getElementById('pdg-ai-guide');
  if (typeof panel.showModal !== 'function') return;
  document.documentElement.classList.add('pdg-unified-chat');
  // Use the browser top layer when supported, so arbitrary public page content
  // (images, sticky bars and stacking contexts) cannot swallow the launcher.
  function showLauncher() {
    if (typeof launch.showPopover !== 'function') return;
    try {
      if (!launch.hasAttribute('popover')) launch.setAttribute('popover','manual');
      if (!launch.matches(':popover-open')) launch.showPopover();
    } catch { launch.removeAttribute('popover'); }
  }
  showLauncher();

  const viewport = window.visualViewport;
  function fitViewport() {
    const width=viewport?.width || document.documentElement.clientWidth || window.innerWidth;
    const height=viewport?.height || window.innerHeight;
    const left=viewport?.offsetLeft || 0;
    const top=viewport?.offsetTop || 0;
    panel.style.setProperty('--pdg-vv-height',height+'px');
    panel.style.setProperty('--pdg-vv-width',width+'px');
    panel.style.setProperty('--pdg-vv-top',top+'px');
    panel.style.setProperty('--pdg-vv-left',left+'px');
    // Wide legacy content must not push the launcher outside the visible phone viewport.
    launch.style.setProperty('--pdg-vv-right-edge',(left+width)+'px');
    launch.style.setProperty('--pdg-vv-bottom-edge',(top+height)+'px');
  }
  function showChat(restoreFocus=true) {
    const helperPanel=guideView.querySelector('#pdg-panel');
    if(helperPanel)helperPanel.hidden=true;
    guideView.hidden = true;
    frame.hidden = false;
    guide.textContent = 'Помощ';
    guide.setAttribute('aria-expanded','false');
    if(restoreFocus)guide.focus();
  }
  guide.addEventListener('click', () => {
    if (!guideView.hidden) { showChat(); return; }
    const helper = document.getElementById('pdg-help');
    const helperPanel = helper?.querySelector('#pdg-panel');
    if (!helper || !helperPanel) { location.href='/help-center.html'; return; }
    if (!guideView.contains(helper)) {
      guideView.append(helper);
      helper.querySelector('#pdg-close')?.addEventListener('click', event => {
        event.stopImmediatePropagation();
        showChat();
      }, true);
    }
    helperPanel.hidden = false;
    guideView.hidden = false;
    frame.hidden = true;
    guide.textContent = 'Към чата';
    guide.setAttribute('aria-expanded','true');
    guide.focus();
  });
  launch.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (panel.open) return;
    if (!frame.hasAttribute('src')) frame.src = launch.href;
    fitViewport();
    panel.showModal();
    document.documentElement.classList.add('pdg-ai-open');
    launch.setAttribute('aria-expanded','true');
    close.focus({preventScroll:true});
  });
  close.addEventListener('click', () => panel.close());
  panel.addEventListener('close', () => {
    showChat(false);
    document.documentElement.classList.remove('pdg-ai-open');
    launch.setAttribute('aria-expanded','false');
    showLauncher();
    launch.focus({preventScroll:true});
  });
  panel.addEventListener('click', event => {
    if (event.target !== panel) return;
    const rect=panel.getBoundingClientRect();
    if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)panel.close();
  });
  frame.addEventListener('load', () => {
    try {
      frame.contentDocument?.addEventListener('keydown', event => {
        if (event.key === 'Escape' && panel.open) { event.preventDefault(); panel.close(); }
      });
    } catch {}
  });
  viewport?.addEventListener('resize', fitViewport);
  viewport?.addEventListener('scroll', fitViewport);
  window.addEventListener('resize', fitViewport);
  fitViewport();
})();
