# Installation: brew tap redurbabat/red-loop https://github.com/Redurbabat/RED-Loop && brew install --HEAD red-loop
class RedLoop < Formula
  desc "Local control centre for coding agents"
  homepage "https://github.com/Redurbabat/RED-Loop"
  license :cannot_represent
  head "https://github.com/Redurbabat/RED-Loop.git", branch: "main"

  depends_on "node"

  def install
    libexec.install "hub"
    (bin/"red-loop").write_env_script Formula["node"].opt_bin/"node", libexec/"hub/server.mjs", {}
  end

  service do
    run [opt_bin/"red-loop"]
    environment_variables PATH: std_service_path_env, RED_LOOP_QUIET: "1"
    keep_alive crashed: true
    log_path var/"log/red-loop.log"
    error_log_path var/"log/red-loop.log"
  end

  test do
    ENV["RED_LOOP_HOME"] = testpath/"daten"
    ENV["RED_LOOP_PROBE"] = "1"
    assert_match "RED Loop ist bereit", shell_output(bin/"red-loop")
  end
end
