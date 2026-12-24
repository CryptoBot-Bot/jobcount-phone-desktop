; build/installer.nsh
;
; Added by electron-builder to the installer (package.json "build.nsis": one press, for the person who installs it, in
; their own folder, where an update needs nobody's permission).
;
; Up to 1.2.0-beta.1 the app could stand in Program Files, "for all users": every update of such a copy went through the
; wizard and Windows' own question. The first installer of the new kind takes that copy away, after the new one is in
; place. Windows asks once for it, and never again. If the person says No, the new copy works all the same, and the next
; update asks again. The shop's pairing and settings are in the person's own folder and are not touched.
!macro customInstall
  ReadRegStr $R7 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${if} $R7 != ""
  ${andIf} ${FileExists} "$R7\${UNINSTALL_FILENAME}"
    ; from a copy of itself: it can't delete the folder it runs from
    CopyFiles /SILENT "$R7\${UNINSTALL_FILENAME}" "$PLUGINSDIR\JobCount Phone update.exe"
    ExecShellWait "runas" "$PLUGINSDIR\JobCount Phone update.exe" "/S /KEEP_APP_DATA /allusers --updated _?=$R7" SW_HIDE
    ClearErrors

    ; the button on the taskbar led to the old copy
    StrCpy $R6 "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk"
    ${if} ${FileExists} "$R6"
      CreateShortCut "$R6" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      WinShell::SetLnkAUMI "$R6" "${APP_ID}"
      ClearErrors
    ${endIf}
  ${endIf}
!macroend
