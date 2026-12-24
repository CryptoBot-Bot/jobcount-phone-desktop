// src/messages/pageLook.js
//
// The Messages page in this app's look (src/shared/look.css): a sheet of styles put over the page's own. Only how it
// looks: nothing of the page's is moved in its code or switched off. The first half is the phone app's sheet
// (jobcount-phone-mobile src/pageLook.ts, the Eagle tone); the second is the computer's: the open conversation in the
// middle of the window, beside the phone, and the list of people at the right edge (owner, 2026-12-23), where the page in
// a browser floats the conversation as a window.
//
// The page's classes are jobcount views/mechanic-manager/phone/console.ejs; one that is renamed there keeps the page's
// own style here, nothing breaks.
"use strict";
const L = require("../shared/look");

const font = "'Barlow', 'Segoe UI', system-ui, sans-serif";
const big = "'Barlow Condensed', 'Barlow', sans-serif";
const A = "html.jc-phone-app ";
const LOAD = "@import url('https://fonts.googleapis.com/css2?family=Barlow:wght@500;600;700&family=Barlow+Condensed:wght@600;700&display=swap');";
const avatars = L.tiles.map((t, i) => `${A}.conv-row:nth-child(${L.tiles.length}n+${i + 1}) .conv-avatar{background:${t}!important}`).join("");

// The list of people takes this part of the whole window; its edge can be dragged (EDGE), and the app keeps it.
const LIST_SHARE = 0.25;
const BESIDE = 470; // the tabs and the phone, which stand outside the page

const HEAD = 79; // the title and its band: the same height as in the phone's half of the window (styles.css .pane-head)

const MESSAGES = `
html.jc-phone-app{--jcp-text:${L.text};--jcp-muted:${L.muted};--jcp-panel:${L.panel};--jcp-ground:${L.bg};--jcp-ink:${L.ink};--jcp-on-ink:#fff;--jcp-accent:${L.accent};--jcp-slab:${L.slab};--jcp-on-accent:#fff;--jcp-font:${font};--jcp-big:${big}}
${A}body,${A}button,${A}input,${A}textarea,${A}select{font-family:${font}!important;-webkit-font-smoothing:antialiased}
${A}body{background:${L.bg}!important;color:${L.text}!important}
${A}.sb-shell,${A}.sb-msg-grid,${A}.sb-view,${A}.sb-msg-side,${A}.sb-msg-side .tab-content,${A}.sb-msg-side .tab-content.bg-white,${A}.slick-card{background:${L.bg}!important}
${A}::-webkit-scrollbar{width:10px;height:10px}
${A}::-webkit-scrollbar-thumb{background:#c9bfd4;border-radius:5px;border:2px solid ${L.bg}}
${A}::-webkit-scrollbar-track{background:transparent}

/* the list */
${A}.sb-msg-side::before{content:'Messages';display:block;box-sizing:border-box;flex:0 0 ${HEAD}px;height:${HEAD}px;font:700 40px/40px ${big};text-transform:uppercase;padding:27px 16px 0;border-bottom:5px solid;border-image:${L.stripe} 1;color:${L.text}}
${A}#directoryTabs{display:none!important}
${A}.sb-msg-side-head{background:transparent!important;border:0!important;padding:12px 16px 10px!important;gap:10px!important}
${A}#msgSideSearch{height:42px!important;border-radius:6px!important;padding-left:42px!important;background:${L.panel}!important;color:${L.text}!important;font-weight:500;border:2px solid ${L.rule}!important}
${A}#msgSideSearch::placeholder{color:${L.soft}!important}
${A}.sb-msg-side-head .bi-search{left:15px!important;color:${L.soft}!important;font-size:16px;z-index:2}
${A}.sb-msg-side-head .btn-primary{width:42px;height:42px;border:0!important;border-radius:6px!important;background:${L.accent}!important;color:${L.onAccent}!important;font-size:18px;box-shadow:none!important}
${A}#conversationsList{padding:0 16px 24px}
${A}.conv-group{margin-bottom:10px}
${A}.conv-group-h{position:static!important;background:transparent!important;border:0!important;padding:8px 0 6px!important;font:700 20px/24px ${big}!important;letter-spacing:0!important;color:${L.text}!important}
${A}.conv-group.is-unread .conv-group-h{color:${L.text}!important}
${A}.conv-group-h .cgh-n{color:${L.muted}!important;font-size:13px!important}
${A}.conv-group-h .cgh-dot{display:none}
${A}.conv-row{background:${L.panel}!important;color:${L.text};border:0!important;gap:12px!important;position:relative;border-radius:6px;margin-bottom:6px;min-height:60px;padding:8px 10px!important}
${A}.conv-row:hover{box-shadow:inset 0 0 0 2px ${L.line}}
${A}.conv-row.unread{box-shadow:inset 7px 0 0 ${L.accent};padding-left:18px!important}
${A}.conv-row.is-active{background:${L.tint}!important}
${A}.conv-avatar{color:#fff!important;border-radius:6px!important;font-family:${big}!important;font-size:20px!important}
${A}.conv-row .conv-avatar{width:42px!important;height:42px!important;font-size:20px!important}
${avatars}
${A}.conv-row.unread .conv-avatar::after{display:none!important}
${A}.conv-row .conv-name{color:${L.text}!important;font:700 21px/24px ${big}!important}
${A}.conv-row .conv-when{font-family:${font}!important;font-size:12.5px!important;font-variant-numeric:tabular-nums;color:${L.muted}!important}
${A}.conv-row.unread .conv-when{color:${L.text}!important;font-weight:600}
${A}.conv-row .conv-preview{color:${L.muted}!important;font-size:14px!important}
${A}.conv-row.unread .conv-preview{color:${L.text}!important;font-weight:500}
/* the name has its line to itself; where else they write, and who answers, stand under it as small signs */
${A}.conv-row .conv-body{position:relative;display:grid;grid-template-columns:minmax(0,1fr) repeat(5,auto);column-gap:4px;align-items:center}
${A}.conv-row :is(.conv-line1,.conv-line2){display:contents}
${A}.conv-row .conv-name{grid-row:1;grid-column:1/-1;margin-right:72px!important}
${A}.conv-row .conv-when{position:absolute;right:0;top:4px;margin:0!important}
${A}.conv-row .conv-preview{grid-row:2;grid-column:1}
${A}.conv-row :is(.conv-yelp-pill,.conv-ai-pill,.conv-todo-pill){grid-row:2;margin:0!important}
${A}.conv-row :is(.conv-yelp-pill,.conv-ai-pill){display:inline-flex;align-items:center;justify-content:center;height:20px;padding:0 5px!important;border-radius:4px!important;font-size:10px!important}
${A}.conv-row :is(.conv-yelp-pill,.conv-ai-pill):has(.bi){width:20px;padding:0!important;font-size:0!important}
${A}.conv-row :is(.conv-yelp-pill,.conv-ai-pill) .bi{font-size:12px!important;margin:0!important}
/* to-dos have a line of their own: beside the words they pushed them, and the count, out of place (owner, 2026-12-24) */
${A}.conv-row .conv-todos{grid-row:3;grid-column:1/-1}
/* how many are unread: a red bubble on the corner of the picture, the same place in every row (owner, 2026-12-24) */
${A}.conv-row .conv-unread-badge{position:absolute;z-index:2;top:-7px;left:0;transform:translateX(-100%);box-sizing:border-box;min-width:24px!important;height:24px;line-height:20px;padding:0 5px!important;margin:0!important;border:2px solid ${L.panel};border-radius:12px!important;background:${L.unread}!important;color:#fff!important;font-size:13px!important;font-weight:700!important}
${A}#aiRobot .air-bot{border-radius:8px!important;box-shadow:0 8px 22px rgba(8,12,24,.28)!important}

/* a conversation */
${A}.fleet-win,${A}.fleet-win-body,${A}#panelSms{background:${L.bg}!important}
${A}.fleet-win-head{background:${L.ink}!important;color:#fff!important;min-height:58px!important;border-bottom:5px solid;border-image:${L.stripe} 1}
${A}.fleet-win-name{font:700 24px/27px ${big}!important}
${A}.fleet-win-sub{font-size:12.5px!important;opacity:1!important;color:${L.inkMuted}!important}
${A}.fleet-win-actions{align-items:center}
${A}.fleet-win-btn{color:${L.inkAccent}!important}
/* Call stands beside the name and says so: beside the zoom it was pressed by mistake (owner, 2026-12-23) */
${A}.fleet-win-actions{display:contents}
${A}.fleet-win-titlewrap{flex:0 1 auto!important}
${A}.fleet-win-btn.fw-call:not([hidden]){display:inline-flex!important;align-items:center;gap:9px;width:auto!important;height:42px;margin:0 14px;padding:0 17px 0 14px;background:${L.spark}!important;color:${L.onSpark}!important;border-radius:6px!important;font-size:16px!important}
${A}.fleet-win-btn.fw-call::after{content:'Call';font:700 21px/1 ${big};text-transform:uppercase}
${A}.fleet-win-btn.fw-call:hover{filter:brightness(1.06)}
${A}.fleet-win-zoom{margin-left:auto}
${A}#smsMessageList{background:${L.bg}!important;padding:12px 16px!important}
${A}.chat-bubble{font-size:15px!important;line-height:1.4;padding:9px 14px!important;border-radius:6px!important}
${A}.chat-bubble-me{background:${L.slab}!important;color:${L.onAccent}!important;border-bottom-right-radius:0!important}
${A}.chat-bubble-them{background:${L.panel}!important;color:${L.text}!important;border-bottom-left-radius:0!important;box-shadow:none!important;-webkit-user-select:text!important;user-select:text!important}
/* Yelp, Instagram, Facebook keep their own colours: nobody takes one for a text (owner, 2026-12-23) */
${A}.chat-bubble.is-yelp.chat-bubble-me{background:#C4262E!important}
${A}.chat-bubble.is-yelp.chat-bubble-them{background:#FFF0F0!important;border:0!important;border-left:4px solid #C4262E!important}
${A}.chat-bubble.is-ig.chat-bubble-me{background:linear-gradient(135deg,#833AB4,#C13584 60%,#D62F6B)!important}
${A}.chat-bubble.is-ig.chat-bubble-them{background:#FCEFF7!important;border:0!important;border-left:4px solid #C13584!important}
${A}.chat-bubble.is-ig.is-fb.chat-bubble-me{background:#0A5FE0!important}
${A}.chat-bubble.is-ig.is-fb.chat-bubble-them{background:#ECF3FF!important;border-left-color:#0866FF!important}
${A}.chat-yelp-tag{font-size:11px!important;padding:1px 6px!important}
${A}.chat-timestamp:has(.chat-yelp-tag){opacity:1!important}
${A}.chat-bubble-them.is-unread{box-shadow:0 0 0 2px ${L.accent}!important}
${A}.chat-bubble-them a{color:${L.link}!important}
${A}.chat-timestamp{font-size:11.5px!important;opacity:.78!important}
${A}.chat-unread-dot{color:${L.link}!important}
${A}#panelSms>.p-3.border-top{background:${L.panel}!important;border-top:2px solid ${L.rule}!important}
/* a long conversation takes no height from it, or the typing box goes under the edge (owner, 2026-12-24) */
${A}.fleet-win #panelSms>.p-3.border-top{flex:0 0 auto!important;max-height:60%!important}
${A}#panelSms>.p-3.border-top>#smsForm{background:transparent!important}
${A}#smsForm .btn-light{background:${L.bg}!important;color:${L.link}!important;border:0!important;border-radius:6px!important;font-size:17px}
${A}#smsInput{background:#fff!important;color:${L.text}!important;border:2px solid ${L.rule}!important;border-radius:6px!important;min-height:42px;padding:8px 14px!important;line-height:22px!important;box-shadow:none!important}
${A}#smsInput::placeholder{color:${L.soft}!important}
${A}#btnSmsSend{background:${L.slab}!important;color:${L.onAccent}!important;border:0!important;border-radius:6px!important}
${A}#btnSmsSend.is-yelp{background:#C4262E!important}
${A}#btnSmsSend.is-ig{background:#C13584!important}
${A}#btnSmsSend.is-ig.is-fb{background:#0866FF!important}
${A}.btn-primary,${A}.aiw-go,${A}.nq-btn.is-primary,${A}.sp-btn.is-primary{background:${L.slab}!important;border-color:transparent!important;color:${L.onAccent}!important;box-shadow:none!important}
${A}.btn-primary:disabled{opacity:.5}
${A}.vp-option{border-radius:6px!important;background:${L.bg}!important;border:0!important}
${A}.vp-option-polished{background:${L.tint}!important}
${A}.vp-option-use{min-height:40px;padding:0 16px!important;border-radius:6px!important;font-weight:700!important;font-size:15px!important}
${A}.vp-option-use.btn-light{background:${L.panel}!important;border:2px solid ${L.rule}!important;color:${L.text}!important}
${A}.aiw{background:${L.bg}!important;border:0!important;border-radius:6px!important}
${A}.aiw-row textarea,${A}.aiw-mic,${A}.aiw-go{border-radius:6px!important}
${A}#convCards,${A}#bookingBar{background:${L.bg}!important;border-color:${L.line}!important;padding-left:14px!important;padding-right:14px!important}
${A}#convCards .cc-msum{border-radius:6px!important;min-height:40px!important}
${A}.bkb-btn{border-radius:6px!important}
/* the customer and their cars, opened: its own height, up to what the chat and the typing box leave it, and it scrolls.
   A long conversation squeezed it to a strip (owner, 2026-12-23): both could shrink, and the longer one won. */
${A}#panelSms>#convCards:not(.jcp-folded){flex:0 0 auto!important}
${A}.chat-ctx-menu,${A}.att-chip{border-radius:6px!important}
${A}.modal-content{border-radius:6px!important}

/* its questions and offers: a card in the middle of the window, not a sheet along its foot */
@media (min-width:560px){${A}.jcp-sheet{justify-content:center;align-items:center}${A}.jcp-box{width:min(460px,92%);border-radius:8px!important}${A}.jcp-tip{left:auto;right:24px;max-width:360px}}

/* wide enough for two: the conversation, and the list of people at its right */
@media (min-width:721px){
${A}{--jc-share:${LIST_SHARE};--jc-list:clamp(300px,calc(var(--jc-share)*(100vw + ${BESIDE}px)),calc(100vw - 420px))}
#jcEdge{position:fixed;top:0;bottom:0;right:calc(var(--jc-list) - 5px);width:10px;z-index:1036;cursor:col-resize;touch-action:none}
#jcEdge::after{content:'';position:absolute;top:0;bottom:0;left:3px;width:4px;background:${L.accent};opacity:0;transition:opacity .12s}
#jcEdge:hover::after,html.jc-dragging #jcEdge::after{opacity:1}
html.jc-dragging,html.jc-dragging *{cursor:col-resize!important;user-select:none!important}
${A}body>main.container,${A}body>main{max-width:none!important;width:100%!important;padding:0!important;margin:0!important}
${A}.sb-shell{display:block!important;min-height:0!important}
${A}.sb-main{padding:0!important;min-height:0!important}
${A}.sb-view.is-active[data-view="messages"]{height:100vh!important;gap:0!important;padding:0!important}
${A}#viewMessages>.sb-view-header{display:none!important}
${A}.sb-msg-grid{grid-template-columns:minmax(0,1fr) var(--jc-list)!important;gap:0!important;height:100vh!important}
${A}.sb-msg-side{grid-column:2;grid-row:1;border:0!important;border-radius:0!important;box-shadow:none!important;height:100vh!important;min-height:0!important;border-left:1px solid ${L.line}!important}
${A}.sb-msg-grid::after{content:'Choose a conversation';grid-column:1;grid-row:1;box-sizing:border-box;height:100vh;display:flex;align-items:center;justify-content:center;font:500 16px/22px ${font};color:${L.muted};background:${L.stripe} 0 ${HEAD - 5}px/100% 5px no-repeat ${L.bg}}
${A}.sb-msg-main{display:none!important}
${A}.fleet-win[data-channel="sms"]:not(.minimized){left:0!important;top:0!important;right:var(--jc-list)!important;bottom:0!important;width:auto!important;height:auto!important;max-width:none!important;max-height:none!important;border:0!important;border-radius:0!important;box-shadow:none!important}
${A}.fleet-win[data-channel="sms"] .fleet-win-resize,${A}.fleet-win[data-channel="sms"] .fw-min{display:none!important}
${A}.fleet-win[data-channel="sms"] .fleet-win-head{cursor:default!important;box-sizing:border-box;height:${HEAD}px;min-height:${HEAD}px!important;padding:14px 14px 0 18px!important;align-items:center}
${A}.fleet-win-name,${A}.fleet-win-sub{max-width:none!important}
${A}.chat-bubble{max-width:min(78%,560px)!important}
/* Alex's button: in the head of the list, where it covers nobody's row; what it opens hangs from it */
${A}#aiRobot{left:auto!important;right:16px!important;top:20px!important;bottom:auto!important}
${A}#aiRobot .air-bot{width:42px!important;height:42px!important;font-size:20px!important;animation:none!important;box-shadow:none!important}
${A}#aiRobot .air-bot-panel{left:auto!important;right:0!important;top:52px!important;bottom:auto!important}
}
@media (max-width:720.98px){#jcEdge{display:none}}
`;

// The edge between the conversation and the people: dragged, the list is wider or narrower; pressed twice, as it was.
// The page only shows it; the app keeps the width (controller.js "list").
const EDGE = `(function(){
function start(){
  if(!document.querySelector('.sb-msg-grid')||document.getElementById('jcEdge'))return;
  var root=document.documentElement,e=document.createElement('div');
  e.id='jcEdge';e.title='Drag to make the list wider or narrower. Double-click: as it was';
  var set=function(s){root.style.setProperty('--jc-share',String(s))};
  var tell=function(s){try{window.ReactNativeWebView.postMessage(JSON.stringify({type:'list',share:s}))}catch(x){}};
  e.addEventListener('pointerdown',function(d){
    if(d.button)return;
    d.preventDefault();e.setPointerCapture(d.pointerId);root.classList.add('jc-dragging');
    var s=null;
    function move(m){s=Math.min(.6,Math.max(.1,(window.innerWidth-m.clientX)/(window.innerWidth+${BESIDE})));set(s)}
    function up(){e.removeEventListener('pointermove',move);e.removeEventListener('pointerup',up);e.removeEventListener('pointercancel',up);root.classList.remove('jc-dragging');if(s!==null)tell(s)}
    e.addEventListener('pointermove',move);e.addEventListener('pointerup',up);e.addEventListener('pointercancel',up);
  });
  e.addEventListener('dblclick',function(){set(${LIST_SHARE});tell(0)});
  document.body.appendChild(e);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();`;

// The shop's calendar (jobcount views/mechanic-manager/bookings.ejs), without the site around it, under the same head
// as the rest of the window. What is a colour of meaning there (confirmed, showed up, who booked) stays its own.
const CALENDAR = `
html:not(.jc-dressed){visibility:hidden}
nav.navbar,.glass-navbar,.jc-footer,footer,#backToTop,.jc-back-top,.bk-topbar{display:none!important}
html,body{background:${L.bg}!important;margin:0!important;padding:0!important}
body,button,input,select,textarea{font-family:${font}!important;-webkit-font-smoothing:antialiased}
body{color:${L.text}!important}
body>main.container{max-width:none!important;width:auto!important;margin:0!important;padding:0!important}
::-webkit-scrollbar{width:10px;height:10px}
::-webkit-scrollbar-thumb{background:#c9bfd4;border-radius:5px;border:2px solid ${L.bg}}
::-webkit-scrollbar-track{background:transparent}
.bk-page{max-width:none!important;margin:0!important;padding:0 16px 16px!important}
.bk-page::before{content:'Calendar';display:block;box-sizing:border-box;height:${HEAD}px;margin:0 -16px 12px;font:700 40px/40px ${big};text-transform:uppercase;padding:27px 16px 0;border-bottom:5px solid;border-image:${L.stripe} 1;color:${L.text}}
.bk-tabs{display:inline-flex!important;gap:0!important;margin:0 0 10px!important;padding:0!important;border:2px solid ${L.rule}!important;border-radius:6px!important;overflow:hidden;background:${L.panel}!important;box-shadow:none!important}
.bk-tab{height:38px;padding:0 18px!important;border:0!important;border-radius:0!important;background:transparent!important;color:${L.text}!important;font:700 18px/1 ${big}!important;text-transform:uppercase;box-shadow:none!important}
.bk-tab.is-active{background:${L.ink}!important;color:#fff!important}
.bk-monthbar .month-label{font:700 27px/32px ${big}!important;color:${L.text}!important}
.bk-nav-btn,.bk-today-btn{border-radius:6px!important}
.bk-new-btn{border:0!important;border-radius:6px!important;background:${L.slab}!important;color:#fff!important;font:700 18px/1 ${big}!important;text-transform:uppercase;box-shadow:none!important}
.bk-monthbar,.bk-grid,.bk-modal{border-radius:6px!important}
/* a month in one look: the weeks share the height of the window */
.bk-cell{min-height:max(74px,calc((100vh - 326px)/6))!important}
`;

// Puts a sheet into the page as soon as there is a document to put it into, and keeps it last.
const put = (css, id) => `(function(){var css=${JSON.stringify(css)},id='${id}';
function put(){var home=document.body||document.head||document.documentElement;if(!home)return false;
var s=document.getElementById(id);if(!s){s=document.createElement('style');s.id=id;s.textContent=css}home.appendChild(s);return true}
if(!put()){var o=new MutationObserver(function(){if(put())o.disconnect()});o.observe(document,{childList:true})}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',put)})();`;

// The calendar is shown when it is dressed, not while the site's own look flies by.
const DRESSED = `(function(){function done(){document.documentElement.classList.add('jc-dressed')}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',done);else done();setTimeout(done,4000)})();`;

module.exports = {
  /** `share`: the list's part of the window, as the person left it (0: ours). */
  messagesLook: (share) => put(LOAD + MESSAGES.replace(`--jc-share:${LIST_SHARE}`, `--jc-share:${share > 0 ? share : LIST_SHARE}`), "jc-app-look") + EDGE,
  calendarLook: put(LOAD + CALENDAR, "jc-app-look") + DRESSED,
};
