// src/browserTab.js
//
// Pages of JobCount that belong in the browser (a quote, a work order, a customer) open there, each in one tab: a page
// that is open already is brought to the front, not opened a second time (owner, 2026-12-23).
//
// A program can hand a browser an address, but the browser always makes a new tab of it, and a page can't bring its own
// tab forward. So the two halves meet:
//   1. the browser is sent to /phone-device/browser/open (jobcount routes/phoneBrowserLink.js) with the wanted address
//      and a mark. That page asks the site's other tabs; nobody has it → it becomes the wanted page, and that is all;
//   2. the tab that has it puts the mark at the head of its title for a moment (jobcount public/js/deskTabs.js). Here
//      Windows is asked for the browser tab whose name carries the mark, as a screen reader would ask, and to select it.
//      The asking tab, out of sight now, closes itself.
// Titles are only compared with the mark; nothing is kept or sent. If no tab is found in time, the page opens anew.
"use strict";
const { spawn } = require("child_process");
const { randomBytes } = require("crypto");
const { shell } = require("electron");

const LOOK_FOR_MS = 4000;

// Walks the browser's own window, never into the page (ControlType Document): that would make the browser build an
// accessibility tree of it. No double quotes in here: the whole of it is one argument to PowerShell, nothing on disk.
const FIND_TAB = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$ae = [System.Windows.Automation.AutomationElement]
$ct = [System.Windows.Automation.ControlType]
$walk = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$only = @($env:JC_PIDS -split ',' | Where-Object { $_ })
function Find-Tab($el, $depth) {
  $c = $walk.GetFirstChild($el)
  while ($c) {
    $i = $c.Current
    if ($i.ControlType -eq $ct::TabItem) { if ($i.Name -and $i.Name.Contains($env:JC_MARK)) { return $c } }
    elseif ($depth -lt 14 -and $i.ControlType -ne $ct::Document) { $r = Find-Tab $c ($depth + 1); if ($r) { return $r } }
    $c = $walk.GetNextSibling($c)
  }
}
$end = [DateTime]::Now.AddMilliseconds([int]$env:JC_MS)
while ([DateTime]::Now -lt $end) {
  foreach ($w in $ae::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)) {
    if ($w.Current.ClassName -notmatch '^(Chrome_WidgetWin_1|MozillaWindowClass)$') { continue }
    if ($only.Count -and $only -notcontains [string]$w.Current.ProcessId) { continue }
    $t = Find-Tab $w 0
    if ($t) {
      $p = $null
      if ($t.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$p)) { $p.Select() }
      elseif ($t.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $p.Invoke() }
      $v = $null
      if ($w.TryGetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern, [ref]$v) -and $v.Current.WindowVisualState -eq 'Minimized') { $v.SetWindowVisualState('Normal') }
      $w.SetFocus()
      Write-Output 'found'
      exit 0
    }
  }
  Start-Sleep -Milliseconds 120
}
exit 1
`;

function selectTab(mark, pids = "") {
  return new Promise((resolve) => {
    const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", FIND_TAB], {
      windowsHide: true, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, JC_MARK: mark, JC_MS: String(LOOK_FOR_MS), JC_PIDS: String(pids) },
    });
    let said = "";
    p.stdout.on("data", (b) => (said += b));
    p.on("error", () => resolve(false));
    p.on("close", () => resolve(/found/.test(said)));
  });
}

// A page of the shop to fill in is a new one every time.
const ALWAYS_NEW = /\/new\/?$/i;

/** Opens a page of the shop's own site in the person's browser: in the tab that has it, or in a new one. */
async function openInBrowser(url) {
  const to = new URL(url);
  if (process.platform !== "win32" || ALWAYS_NEW.test(to.pathname)) return shell.openExternal(to.href).catch(() => {});
  const mark = "jc-" + randomBytes(6).toString("hex").slice(0, 10);
  const looking = selectTab(mark, process.env.JC_BROWSER_PIDS || "");
  await shell.openExternal(`${to.origin}/phone-device/browser/open#${new URLSearchParams({ to: to.pathname + to.search + to.hash, m: mark })}`).catch(() => {});
  return looking;
}

module.exports = { openInBrowser, selectTab };
