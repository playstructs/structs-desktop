/* Compact Console windows keep the current player and workspace in the header. */
(function () {
  'use strict';
  const nav = document.querySelector('.shell > nav');
  const header = document.querySelector('.shell-header');
  const identity = document.getElementById('identity');
  if (!nav || !header || !identity || !window.matchMedia) return;

  const compact = matchMedia('(max-width:620px)');
  const trigger = document.createElement('button');
  const separate = header.querySelector('.workspace-window');
  const separateHome = document.createComment('workspace window action');
  if (separate) separate.before(separateHome);
  nav.id = 'workspace-navigation';
  trigger.type = 'button';
  trigger.className = 'workspace-switcher';
  trigger.setAttribute('aria-controls',nav.id);
  header.querySelector('.shell-marks').after(trigger);
  function activeLink() {
    return nav.querySelector('a[aria-current="page"]') || nav.querySelector('a');
  }
  function label() {
    const name = activeLink().textContent;
    trigger.textContent = name;
    trigger.setAttribute('aria-label','Switch workspace · '+name);
  }
  function close(restoreFocus) {
    if (!compact.matches) return;
    nav.hidden = true;
    trigger.setAttribute('aria-expanded','false');
    if (restoreFocus) trigger.focus({preventScroll:true});
  }
  function resize() {
    const focus = document.activeElement;
    trigger.hidden = !compact.matches;
    nav.parentElement.classList.toggle('compact-workspaces',compact.matches);
    if (compact.matches) {
      trigger.before(identity);
      if (separate) nav.append(separate);
      close(nav.contains(focus));
    } else {
      nav.prepend(identity);
      if (separate) separateHome.after(separate);
      nav.hidden = false;
      trigger.removeAttribute('aria-expanded');
      if (focus === trigger) activeLink().focus({preventScroll:true});
    }
    if ((focus === separate && !nav.hidden) || identity.contains(focus)) focus.focus({preventScroll:true});
    label();
  }
  function open() {
    nav.hidden = false;
    trigger.setAttribute('aria-expanded','true');
    activeLink().focus({preventScroll:true});
  }
  trigger.onclick = () => nav.hidden ? open() : close(true);
  nav.addEventListener('click',event=>{
    if (event.target.closest('a, .workspace-window')) close(true);
  });
  document.addEventListener('keydown',event=>{
    if (compact.matches && !nav.hidden && event.key === 'Escape') {
      event.preventDefault();
      close(true);
    }
  });
  function outside(event) {
    if (compact.matches && !nav.hidden && !nav.contains(event.target) && !trigger.contains(event.target)) close(false);
  }
  document.addEventListener('pointerdown',outside);
  document.addEventListener('focusin',outside);
  window.addEventListener('hashchange',()=>{close(nav.contains(document.activeElement));label();});
  compact.addEventListener('change',resize);
  resize();
})();
