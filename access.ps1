# Screen-share mode and text size for the Windows window (dot-sourced by
# features.ps1 after tray.ps1). Plain ASCII, no BOM.
#   shareMode   blurs the conversation, the chat list, the page preview and the
#               chat's title (for streams and demos); the top bar's buttons, the
#               usage bar and the message box stay sharp.
#   textScale   1 / 1.15 / 1.3: the whole window's content is drawn larger.
# Both are in the smart menu and remembered in settings.json.

$accessBlur = New-Object System.Windows.Media.Effects.BlurEffect
$accessBlur.Radius = 9; $accessBlur.KernelType = 'Gaussian'
$accessParts = { @($ui.ClaudeBox, $ui.PictureBox, $chatsBox, $ui.TitleText) | Where-Object { $_ } }
$accessApply = {
    foreach ($p in (& $accessParts)) { $p.Effect = if ($script:featCfg.shareMode) { $accessBlur } else { $null } }
    $s = [double]$script:featCfg.textScale; if ($s -lt 0.8 -or $s -gt 2) { $s = 1 }
    $root = $window.Content
    if ($root) { $root.LayoutTransform = if ($s -eq 1) { [System.Windows.Media.Transform]::Identity } else { New-Object System.Windows.Media.ScaleTransform $s, $s } }
    # Easier-to-read letters (Phase 7, setting readableFont): Verdana everywhere in the window.
    if ($script:featCfg.readableFont) { $window.FontFamily = 'Verdana'; $script:accessFontSet = $true }
    elseif ($script:accessFontSet) { $window.FontFamily = 'Segoe UI'; $script:accessFontSet = $false }
}
$accessToggleShare = {
    $script:featCfg.shareMode = -not [bool]$script:featCfg.shareMode; & $featSave; & $accessApply
    & $say $(if ($script:featCfg.shareMode) { 'Screen-share mode on: the conversation and chats are blurred' } else { 'Screen-share mode off' })
}
$accessSetScale = { param([double]$s) $script:featCfg.textScale = $s; & $featSave; & $accessApply; & $say "Text size $([int]($s * 100))%" }
# Smart menu items (smart.ps1 builds the menu; these are added at its end).
$accessMenuItems = {
    @(
        (& $smartItem 'Screen-share mode (blur chats and conversation)' { & $accessToggleShare } -Check ([bool]$script:featCfg.shareMode)),
        (& $smartItem 'Text size 100%' { & $accessSetScale 1 } -Check ([double]$script:featCfg.textScale -eq 1)),
        (& $smartItem 'Text size 115%' { & $accessSetScale 1.15 } -Check ([double]$script:featCfg.textScale -eq 1.15)),
        (& $smartItem 'Text size 130%' { & $accessSetScale 1.3 } -Check ([double]$script:featCfg.textScale -eq 1.3)),
        (& $smartItem 'Text size 150%' { & $accessSetScale 1.5 } -Check ([double]$script:featCfg.textScale -eq 1.5)),
        (& $smartItem 'Text size 200%' { & $accessSetScale 2 } -Check ([double]$script:featCfg.textScale -eq 2))
    )
}
# Names for screen readers on the window's own icon buttons (their tooltips),
# once the window has drawn them.
$accessNames = {
try {
    $todo = New-Object System.Collections.Stack; $todo.Push($window)
    while ($todo.Count) {
        $el = $todo.Pop()
        if ($el -is [System.Windows.Controls.Button] -and -not [System.Windows.Automation.AutomationProperties]::GetName($el) -and $el.ToolTip) {
            [System.Windows.Automation.AutomationProperties]::SetName($el, "$($el.ToolTip)")
        }
        if ($el -is [System.Windows.Media.Visual]) { for ($i = 0; $i -lt [System.Windows.Media.VisualTreeHelper]::GetChildrenCount($el); $i++) { $todo.Push([System.Windows.Media.VisualTreeHelper]::GetChild($el, $i)) } }
    }
}
catch { & $featNote "access names: $_" }
}
$window.Add_Loaded({ & $accessNames })
if ($window.IsLoaded) { & $accessNames }
& $accessApply
