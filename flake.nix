{
  description = "Elo rating tracker for board games";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";
    gomod2nix = {
      url = "github:nix-community/gomod2nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      gomod2nix,
    }:
    let
      supportedSystems = [
        "x86_64-linux"
        "aarch64-darwin"
      ];
      forAllSystems = nixpkgs.lib.genAttrs supportedSystems;
      # Caddyfile snippet generator for hosting elo behind Caddy; see the
      # README "Hosting (NixOS)" section.
      caddySite = import ./nix/caddy.nix { lib = nixpkgs.lib; };
    in
    {
      packages = forAllSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          inherit (gomod2nix.legacyPackages.${system}) buildGoApplication;
          version = self.rev or self.dirtyRev or "dev";
        in
        {
          default = pkgs.callPackage ./nix/default.nix {
            inherit buildGoApplication;
            inherit version;
          };

          # Static Next.js export. The default parameters target the GitHub Pages
          # deployment (basePath "/elo", prod backend); override basePath /
          # apiBaseUrl / bannerText / deploymentNamespace for other installs (e.g. stage).
          frontend = pkgs.callPackage ./nix/frontend.nix {
            apiBaseUrl = "https://toly.is-cool.dev/elo-web-service";
            basePath = "/elo";
            revision = version;
          };
        }
      );

      # The modules receive their pre-built packages via _module.args rather than
      # building them independently, so vendorHash is no longer needed.
      nixosModules.default = { pkgs, ... }: {
        imports = [ ./nix/elo-web-service-module.nix ];
        _module.args.elo-web-service-pkg = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
      };

      # Multi-instance static frontend builder. Import alongside the default
      # (backend) module; instances select their build via `package`.
      nixosModules.frontend = { pkgs, ... }: {
        imports = [ ./nix/elo-frontend-module.nix ];
        _module.args.elo-frontend-pkg = self.packages.${pkgs.stdenv.hostPlatform.system}.frontend;
      };

      # Pure Caddyfile generator — usable from any host module, e.g.
      # `${elo.lib.caddySite { backendAddress = ...; frontendRoot = ...; }}`.
      lib.caddySite = caddySite;

      # The developer environment lives in devenv.nix / devenv.yaml (see
      # https://devenv.sh) — this flake only provides the deployment artifacts.

      checks = {
        x86_64-linux.integration = import ./nix/test-integration.nix {
          pkgs = nixpkgs.legacyPackages.x86_64-linux;
          elo-web-service-pkg = self.packages.x86_64-linux.default;
        };
      }
      // forAllSystems (system: {
        caddy-lib = import ./nix/test-caddy-lib.nix {
          pkgs = nixpkgs.legacyPackages.${system};
          inherit caddySite;
        };
      });
    };
}
