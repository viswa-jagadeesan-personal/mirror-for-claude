# Homebrew formula: lives in github.com/viswa-jagadeesan-personal/homebrew-tap (Formula/).
#   brew install viswa-jagadeesan-personal/tap/mirror-for-claude
class MirrorForClaude < Formula
  desc "See every Claude Code chat live and approve commands from anywhere (beta)"
  homepage "https://viswa-jagadeesan-personal.github.io/mirror-for-claude/"
  url "https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/download/v1.5.0-beta/mirror-for-claude.zip"
  version "1.5.0-beta"
  sha256 "fc2c8ca98ffa587821bc06c7e887d57e7e8ce930425d15a961204c6e78b2fa47"
  license :cannot_represent # PolyForm Noncommercial 1.0.0: free for personal use

  depends_on "node"

  def install
    libexec.install Dir["*"]
    {
      "mirror-for-claude"          => "mirror_web.js",
      "mirror-for-claude-terminal" => "mirror.js",
      "mirror-for-claude-setup"    => "setup.js",
    }.each do |name, file|
      (bin/name).write <<~SH
        #!/bin/bash
        exec "#{formula_opt_bin("node")}/node" "#{opt_libexec}/#{file}" "$@"
      SH
      chmod 0755, bin/name
    end
  end

  def caveats
    <<~EOS
      Connect it to Claude Code once (and again after `brew upgrade`):
        mirror-for-claude-setup
      Then open the browser player with `mirror-for-claude`,
      or the terminal player with `mirror-for-claude-terminal`.
    EOS
  end

  test do
    assert_match "items", shell_output("#{bin}/mirror-for-claude-setup --json")
  end
end
