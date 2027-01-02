; Offers PDF Studio for .pdf files ("Open with" and Settings > Default apps)
; without making it the default. SHCTX is HKCU for a per-user install and HKLM
; for an all-users install.

!define PDF_PROGID "PDFStudio.pdf"
!define APP_KEY "Software\${PRODUCT_NAME}"

!macro customInstall
  ; electron-builder keeps a copy of the whole setup for an auto-updater, which
  ; this app does not have. The uninstaller would leave it behind. It is always
  ; in the current user's folder, whoever the app is installed for.
  ${if} $installMode == "all"
    SetShellVarContext current
  ${endif}
  Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
  RMDir "$LOCALAPPDATA\${APP_PACKAGE_NAME}-updater"
  ${if} $installMode == "all"
    SetShellVarContext all
  ${endif}

  WriteRegStr SHCTX "Software\Classes\${PDF_PROGID}" "" "PDF document"
  WriteRegStr SHCTX "Software\Classes\${PDF_PROGID}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHCTX "Software\Classes\${PDF_PROGID}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr SHCTX "Software\Classes\.pdf\OpenWithProgids" "${PDF_PROGID}" ""

  WriteRegStr SHCTX "${APP_KEY}\Capabilities" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr SHCTX "${APP_KEY}\Capabilities" "ApplicationDescription" "Read, edit, sign and protect PDF documents"
  WriteRegStr SHCTX "${APP_KEY}\Capabilities\FileAssociations" ".pdf" "${PDF_PROGID}"
  WriteRegStr SHCTX "Software\RegisteredApplications" "${PRODUCT_NAME}" "${APP_KEY}\Capabilities"

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  DeleteRegKey SHCTX "Software\Classes\${PDF_PROGID}"
  ; Only our value: the .pdf keys belong to Windows and other programs.
  DeleteRegValue SHCTX "Software\Classes\.pdf\OpenWithProgids" "${PDF_PROGID}"

  DeleteRegValue SHCTX "Software\RegisteredApplications" "${PRODUCT_NAME}"
  DeleteRegKey SHCTX "${APP_KEY}\Capabilities"
  DeleteRegKey /ifempty SHCTX "${APP_KEY}"

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
