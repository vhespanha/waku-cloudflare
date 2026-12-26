{
  description = "Dev shell for waku-cloudflare: Node, pnpm (through Corepack), Playwright browsers";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      devShells = forAllSystems (
        pkgs:
        let
          shellWith =
            nodejs:
            pkgs.mkShell {
              packages = [
                nodejs
                # Node 25 and newer come without it.
                pkgs.corepack
                pkgs.actionlint
              ];

              shellHook = ''
                devshell="$PWD/.devshell"
                mkdir -p "$devshell/bin"

                # pnpm at the exact version in the nearest package.json's packageManager.
                export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
                corepack enable --install-directory "$devshell/bin" pnpm
                export PATH="$devshell/bin:$PATH"

                export WRANGLER_SEND_METRICS=false

                # Playwright's downloaded browsers do not run on NixOS. Serve the
                # nixpkgs builds under the revisions the installed Playwright
                # expects; nixpkgs may lag a revision or two behind.
                export PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1
                export PLAYWRIGHT_BROWSERS_PATH="$devshell/playwright-browsers"
                rm -rf "$PLAYWRIGHT_BROWSERS_PATH"
                mkdir -p "$PLAYWRIGHT_BROWSERS_PATH"
                browsers_json=$(find node_modules/.pnpm -maxdepth 4 -path "*/playwright-core@*/browsers.json" 2>/dev/null | sort | tail -1)
                if [ -n "$browsers_json" ]; then
                  node -e '
                    const fs = require("fs");
                    const path = require("path");
                    const [json, nixDir, out] = process.argv.slice(1);
                    const want = new Map(
                      JSON.parse(fs.readFileSync(json, "utf8")).browsers.map(
                        (b) => [b.name.replaceAll("-", "_"), b.revision],
                      ),
                    );
                    for (const dir of fs.readdirSync(nixDir)) {
                      const name = dir.replace(/-[^-]+$/, "");
                      const rev = want.get(name) ?? dir.slice(name.length + 1);
                      fs.symlinkSync(path.join(nixDir, dir), path.join(out, name + "-" + rev));
                    }
                  ' "$browsers_json" "${pkgs.playwright-driver.browsers}" "$PLAYWRIGHT_BROWSERS_PATH"
                fi
              '';
            };
        in
        rec {
          default = node24;
          # CI picks one of these for each version set.
          node22 = shellWith pkgs.nodejs_22;
          node24 = shellWith pkgs.nodejs_24;
          node26 = shellWith pkgs.nodejs_26;
        }
      );

      formatter = forAllSystems (pkgs: pkgs.nixfmt);

      checks = forAllSystems (pkgs: {
        # The dev shell runs the browsers from nixpkgs, so the test runner has to match them.
        playwright-version =
          let
            inherit (nixpkgs.lib.importJSON ./package.json) devDependencies;
            runner = devDependencies."@playwright/test";
            browsers = pkgs.playwright-driver.version;
          in
          if runner == browsers then
            pkgs.emptyFile
          else
            throw "Set @playwright/test in package.json to ${browsers}, the version of playwright-driver in nixpkgs. Found ${runner}.";

        lint =
          pkgs.runCommand "lint"
            {
              nativeBuildInputs = [
                pkgs.nixfmt
                pkgs.actionlint
                pkgs.shellcheck
              ];
            }
            ''
              nixfmt --check ${self}/flake.nix
              actionlint ${self}/.github/workflows/*.yml
              touch $out
            '';
      });
    };
}
