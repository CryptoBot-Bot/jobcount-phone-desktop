// src/messages/pageLook.js
//
// The Messages page in this app's look (src/shared/look.css): a sheet of styles put over the page's own. Only how it
// looks: nothing of the page's is moved in its code or switched off. The first half is the phone app's sheet
// (jobcount-phone-mobile src/pageLook.ts, the Eagle tone); the second is the computer's: the list on the left and the
// open conversation docked beside it, where the page in a browser floats it as a window.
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
${A}.conv-row .conv-unread-badge{background:${L.accent}!important;color:${L.onAccent}!important;min-width:22px!important;height:22px;line-height:22px;padding:0 7px!important;font-size:12px!important;font-weight:700!important;border-radius:4px!important}
${A}#aiRobot .air-bot{border-radius:8px!important;box-shadow:0 8px 22px rgba(8,12,24,.28)!important}

/* a conversation */
${A}.fleet-win,${A}.fleet-win-body,${A}#panelSms{background:${L.bg}!important}
${A}.fleet-win-head{background:${L.ink}!important;color:#fff!important;min-height:58px!important;border-bottom:5px solid;border-image:${L.stripe} 1}
${A}.fleet-win-name{font:700 24px/27px ${big}!important}
${A}.fleet-win-sub{font-size:12.5px!important;opacity:1!important;color:${L.inkMuted}!important}
${A}.fleet-win-actions{align-items:center}
${A}.fleet-win-btn{color:${L.inkAccent}!important}
${A}.fleet-win-btn.fw-call{background:${L.spark}!important;color:${L.onSpark}!important;border-radius:6px!important}
${A}#smsMessageList{background:${L.bg}!important;padding:12px 16px!important}
${A}.chat-bubble{font-size:15px!important;line-height:1.4;padding:9px 14px!important;border-radius:6px!important}
${A}.chat-bubble-me{background:${L.slab}!important;color:${L.onAccent}!important;border-bottom-right-radius:0!important}
${A}.chat-bubble-them{background:${L.panel}!important;color:${L.text}!important;border-bottom-left-radius:0!important;box-shadow:none!important;-webkit-user-select:text!important;user-select:text!important}
${A}.chat-bubble-them.is-unread{box-shadow:0 0 0 2px ${L.accent}!important}
${A}.chat-bubble-them a{color:${L.link}!important}
${A}.chat-timestamp{font-size:11.5px!important;opacity:.78!important}
${A}.chat-unread-dot{color:${L.link}!important}
${A}#panelSms>.p-3.border-top{background:${L.panel}!important;border-top:2px solid ${L.rule}!important}
${A}#panelSms>.p-3.border-top>#smsForm{background:transparent!important}
${A}#smsForm .btn-light{background:${L.bg}!important;color:${L.link}!important;border:0!important;border-radius:6px!important;font-size:17px}
${A}#smsInput{background:#fff!important;color:${L.text}!important;border:2px solid ${L.rule}!important;border-radius:6px!important;min-height:42px;padding:8px 14px!important;line-height:22px!important;box-shadow:none!important}
${A}#smsInput::placeholder{color:${L.soft}!important}
${A}#btnSmsSend{background:${L.slab}!important;color:${L.onAccent}!important;border:0!important;border-radius:6px!important}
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
${A}.chat-ctx-menu,${A}.att-chip{border-radius:6px!important}
${A}.modal-content{border-radius:6px!important}

/* its questions and offers: a card in the middle of the window, not a sheet along its foot */
@media (min-width:560px){${A}.jcp-sheet{justify-content:center;align-items:center}${A}.jcp-box{width:min(460px,92%);border-radius:8px!important}${A}.jcp-tip{left:auto;right:24px;max-width:360px}}

/* wide enough for two: the list, and the conversation docked beside it */
@media (min-width:721px){
${A}{--jc-list:300px}
${A}body>main.container,${A}body>main{max-width:none!important;width:100%!important;padding:0!important;margin:0!important}
${A}.sb-shell{display:block!important;min-height:0!important}
${A}.sb-main{padding:0!important;min-height:0!important}
${A}.sb-view.is-active[data-view="messages"]{height:100vh!important;gap:0!important;padding:0!important}
${A}#viewMessages>.sb-view-header{display:none!important}
${A}.sb-msg-grid{grid-template-columns:var(--jc-list) 1fr!important;gap:0!important;height:100vh!important}
${A}.sb-msg-side{border:0!important;border-radius:0!important;box-shadow:none!important;height:100vh!important;min-height:0!important;border-right:1px solid ${L.line}!important}
${A}.sb-msg-grid::after{content:'Choose a conversation';grid-column:2;grid-row:1;box-sizing:border-box;height:100vh;display:flex;align-items:center;justify-content:center;font:500 16px/22px ${font};color:${L.muted};background:${L.stripe} 0 ${HEAD - 5}px/100% 5px no-repeat ${L.bg}}
${A}.sb-msg-main{display:none!important}
${A}.fleet-win[data-channel="sms"]:not(.minimized){left:var(--jc-list)!important;top:0!important;right:0!important;bottom:0!important;width:auto!important;height:auto!important;max-width:none!important;max-height:none!important;border:0!important;border-radius:0!important;box-shadow:none!important}
${A}.fleet-win[data-channel="sms"] .fleet-win-resize,${A}.fleet-win[data-channel="sms"] .fw-min{display:none!important}
${A}.fleet-win[data-channel="sms"] .fleet-win-head{cursor:default!important;box-sizing:border-box;height:${HEAD}px;min-height:${HEAD}px!important;padding:14px 14px 0 18px!important;align-items:center}
${A}.fleet-win-name,${A}.fleet-win-sub{max-width:none!important}
${A}.chat-bubble{max-width:min(78%,560px)!important}
}
@media (min-width:980px){${A}{--jc-list:340px}}
`;

// The sign-in page of the site, when nobody is signed in here: the same form, without the site around it.
const SIGN_IN = `
html:not(.jc-dressed){visibility:hidden}
nav.navbar,.glass-navbar,.jc-footer,footer,#backToTop,.login-divider,.login-signup-link{display:none!important}
body{background:${L.bg}!important;font-family:${font}!important;margin:0!important;padding:0!important;min-height:100vh;color:${L.text}!important}
body>main.container{max-width:none!important;margin:0!important;padding:0!important}
body::before{content:'Messages';display:block;box-sizing:border-box;height:${HEAD}px;font:700 40px/40px ${big};text-transform:uppercase;padding:27px 16px 0;border-bottom:5px solid;border-image:${L.stripe} 1;color:${L.text}}
.login-shell{padding:34px 16px!important}
.login-shell .col-md-6{flex:0 0 100%!important;max-width:420px!important}
.login-card{background:${L.panel}!important;color:${L.text}!important;border:0!important;border-radius:6px!important;box-shadow:none!important;padding:24px!important;backdrop-filter:none!important}
.login-card::before,.login-logo{display:none!important}
.login-brand{text-align:left!important;margin-bottom:18px!important}
.login-title{font:700 30px/32px ${big}!important;text-transform:uppercase;color:${L.text}!important;background:none!important;-webkit-text-fill-color:${L.text}!important;margin:0!important;letter-spacing:0!important}
.login-sub{font:500 15px/21px ${font}!important;color:${L.muted}!important}
/* our words on the sign-in itself; a page with a code from an email, or a new password, keeps its own */
body:has(#username):has(#password) :is(.login-title,.login-sub){font-size:0!important}
body:has(#username):has(#password) .login-title::after{content:'Sign in to Messages';font-size:30px}
body:has(#username):has(#password) .login-sub::after{content:'Use the account you open JobCount with in the browser. Texts you send go out under your name.';font-size:15px}
.login-card .form-label{color:${L.text}!important;font:600 14px/20px ${font}!important;text-transform:none!important;letter-spacing:0!important}
.login-card .form-control{height:46px!important;background:#fff!important;color:${L.text}!important;border:2px solid ${L.rule}!important;border-radius:6px!important;box-shadow:none!important;font:500 16px/22px ${font}!important}
.login-card .form-control:focus{border-color:${L.accent}!important}
.login-forgot{color:${L.link}!important}
.login-submit{width:100%;min-height:50px;border:0!important;border-radius:6px!important;background:${L.slab}!important;color:#fff!important;font:700 22px/26px ${big}!important;text-transform:uppercase;box-shadow:none!important}
`;

// Puts a sheet into the page as soon as there is a document to put it into, and keeps it last.
const put = (css, id) => `(function(){var css=${JSON.stringify(css)},id='${id}';
function put(){var home=document.body||document.head||document.documentElement;if(!home)return false;
var s=document.getElementById(id);if(!s){s=document.createElement('style');s.id=id;s.textContent=css}home.appendChild(s);return true}
if(!put()){var o=new MutationObserver(function(){if(put())o.disconnect()});o.observe(document,{childList:true})}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',put)})();`;

// The sign-in page is shown when it is dressed, not while the site's own look flies by. "You must be signed in" in red
// is the site's word to somebody who followed a link; here they only opened the app.
const DRESSED = `(function(){function done(){document.querySelectorAll('.alert').forEach(function(a){if(/^\\s*You must be signed in/.test(a.textContent))a.remove()});document.documentElement.classList.add('jc-dressed')}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',done);else done();setTimeout(done,4000)})();`;

module.exports = {
  messagesLook: put(LOAD + MESSAGES, "jc-app-look"),
  signInLook: put(LOAD + SIGN_IN, "jc-app-look") + DRESSED,
};
