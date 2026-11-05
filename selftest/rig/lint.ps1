# Checks a copy of the player without running it: syntax, characters that
# Windows PowerShell could misread, and names used but never defined.
param([string]$File)
$errors = $null; $tokens = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($File, [ref]$tokens, [ref]$errors)
"syntax errors: $($errors.Count)"; $errors | Select-Object -First 8 | ForEach-Object { "   line $($_.Extent.StartLineNumber): $($_.Message)" }
$bytes = [System.IO.File]::ReadAllBytes($File); $non = 0; $line = 1; $where = @()
for ($i = 0; $i -lt $bytes.Length; $i++) { if ($bytes[$i] -eq 10) { $line++ } elseif ($bytes[$i] -gt 127) { $non++; if ($where.Count -lt 6 -and $where -notcontains $line) { $where += $line } } }
"characters outside plain ASCII: $non $(if ($non) { "(lines $($where -join ', '))" })"
$assigned = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
$clean = { param($name) ("$name" -replace '^script:', '') }
foreach ($a in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] }, $true)) {
    $left = $a.Left
    if ($left -is [System.Management.Automation.Language.ConvertExpressionAst]) { $left = $left.Child }
    if ($left -is [System.Management.Automation.Language.VariableExpressionAst]) { $name = & $clean $left.VariablePath.UserPath; [void]$assigned.Add($name) }
}
foreach ($p in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.ParameterAst] }, $true)) { $name = "$($p.Name.VariablePath.UserPath)"; [void]$assigned.Add($name) }
foreach ($f in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.ForEachStatementAst] }, $true)) { $name = "$($f.Variable.VariablePath.UserPath)"; [void]$assigned.Add($name) }
# [ref]$x hands a variable over to be filled in.
foreach ($c in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.ConvertExpressionAst] -and $n.Type.TypeName.Name -eq 'ref' }, $true)) {
    if ($c.Child -is [System.Management.Automation.Language.VariableExpressionAst]) { $name = & $clean $c.Child.VariablePath.UserPath; [void]$assigned.Add($name) }
}
$auto = 'null', 'true', 'false', '_', 'PSScriptRoot', 'env:USERPROFILE', 'env:TEMP', 'Matches', 'PID', 'input', 'this', 'args', 'ErrorActionPreference', 'error', 'PSItem'
$used = $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.VariableExpressionAst] }, $true) | ForEach-Object { & $clean $_.VariablePath.UserPath } | Sort-Object -Unique
$unset = @($used | Where-Object { -not $assigned.Contains($_) -and $auto -notcontains $_ })
"names read but never set anywhere: $(if ($unset.Count) { $unset -join ', ' } else { 'none' })"
