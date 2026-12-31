/** Saved page layout: which panels are open or pinned, how tight the spacing is, and whether the side menu is minimized. */
export type Density = 'dense' | 'ultra'
export type LayoutState = { density: Density; rail: boolean; panels: Record<string, boolean>; pins: Record<string, boolean> }

export const LAYOUT_KEY = 'mkgs-layout'
export const EMPTY_LAYOUT: LayoutState = { density: 'dense', rail: false, panels: {}, pins: {} }

// The same rule is used in the boot script below, where names go into a style sheet.
const SAFE_NAME = /^[^"\\<\n\r\f]{1,160}$/
const flags = (value: unknown) =>
  Object.fromEntries(
    Object.entries(value && typeof value === 'object' && !Array.isArray(value) ? value : {}).filter(
      (entry): entry is [string, boolean] => SAFE_NAME.test(entry[0]) && typeof entry[1] === 'boolean',
    ),
  )

/** Reads a saved or shared layout. Anything unexpected is dropped, so a bad link can never break the page. */
export function parseLayout(text: string | null | undefined): LayoutState | null {
  if (!text) return null
  try {
    const raw = JSON.parse(text)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    return { density: raw.density === 'ultra' ? 'ultra' : 'dense', rail: raw.rail === true, panels: flags(raw.panels), pins: flags(raw.pins) }
  } catch {
    return null
  }
}

/**
 * Runs before the first paint. The server cannot know the saved layout, so this hides or shows the
 * right panels straight away and the page does not jump once React takes over.
 */
export const LAYOUT_BOOT = `(function(){try{var q=new URLSearchParams(location.search).get('layout'),s=null;try{s=q&&JSON.parse(q)}catch(e){}s=s||JSON.parse(localStorage.getItem('${LAYOUT_KEY}')||'null');if(!s)return;var h=document.documentElement;if(s.density==='ultra')h.dataset.density='ultra';if(s.rail===true)h.dataset.rail='on';var c='',p=s.panels||{};for(var k in p){if(!/^[^"\\\\<\\n\\r\\f]{1,160}$/.test(k)||typeof p[k]!=='boolean')continue;var a='[data-panel="'+k+'"]>';c+=p[k]?a+'.cpanel-body{display:block!important}'+a+'.cpanel-head .cpanel-actions{display:flex!important}':a+'.cpanel-body{display:none!important}'+a+'.cpanel-head .cpanel-actions{display:none!important}'}var e=document.createElement('style');e.id='layout-boot';e.textContent=c;document.head.appendChild(e)}catch(e){}})();`
