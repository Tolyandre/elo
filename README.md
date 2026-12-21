# elo

Track friends elo rating in board games. Try it here: https://tolyandre.github.io/elo/

# How to build and run

Development tools (Go, sqlc, delve, gopls, gomod2nix) are managed by [devenv](https://devenv.sh) — see [devenv.nix](devenv.nix) and [devenv.yaml](devenv.yaml), with the tool versions pinned in [devenv.lock](devenv.lock). The [flake.nix](flake.nix) is used only for packaging and deployment (backend, frontend, NixOS modules, VM integration test), not for the dev shell.

I am using NixOS to develop and host this project. Mac and other Linux users can install the Nix package manager.

```bash
# Install Nix package manager
sh <(curl -L https://nixos.org/nix/install) --daemon

# Install devenv
nix profile install nixpkgs#devenv --extra-experimental-features "flakes nix-command"

# Enter the environment (cached — only the first entry downloads/builds it)
devenv shell

# Run a single command in the environment without an interactive shell
devenv shell -- <command>

# Run the backend unit test suite + gofmt gate
make test
```

Optional: activate the environment automatically on `cd` using devenv's built-in shell hook (its direnv replacement):

```bash
# Register the devenv shell hook — add to ~/.zshrc (or ~/.bashrc):
# eval "$(devenv hook zsh)"

# Allow auto-activation in the repo root
devenv allow
```

### VSCode setup

VS Code proposes the recommended extensions on open (see [.vscode/extensions.json](.vscode/extensions.json)):

- [datakurre.devenv](https://marketplace.visualstudio.com/items?itemName=datakurre.devenv) — loads the devenv environment into VS Code (integrated terminal, tasks, debug runs) without direnv.
- [golang.go](https://marketplace.visualstudio.com/items?itemName=golang.go) — Go language support.

The workspace [settings.json](.vscode/settings.json) wires the Go extension's dlv/gopls to `.nix-tools/` — stable, project-relative symlinks into the Nix store that the devenv shell recreates on every entry. No `/nix/store` paths go stale on tool updates, and the Go extension never downloads its own toolchain.

## Dependencies and fast startup

You can use docker compose to start the database with test data. See [makefile](./Makefile):

```bash
# start dependencies (postgres) in docker compose (including db migrations and test data)
make dev-up

# run elo-web-service
make backend-run

# run nextjs app
make frontend-run

# stop dependencies
make dev-down
```

`make dev-up` also starts the [mock-oauth2](mock-oauth2/) server for local development: its login page lists every user from the dev database and lets you sign in as any of them (or as a new display name) without real Google credentials.

You can also run the project with vscode, see [launch.json](.vscode/launch.json).

## Google OAuth2

Elo-web-service uses Google OAuth2 to authenticate users.

To setup credentials use [Google Cloud Console](https://console.developers.google.com/). Create a new project or use existing one.

Create a new OAuth 2.0 Client ID for elo-web-service. Setup authorized JavaScript origins (where static html files are hosted, for GitHub pages I use `https://tolyandre.gitbub.com`). Setup Authorized redirect URIs (I use self-hosted server, in my case it is `https://toly.is-cool.dev/elo-web-service/sessions/oauth/google`).

Download client secret and setup environment variables (see [.env.sample](./elo-web-service/.env.sample))

Edit branding and OAuth consent screen.

Add Data Access scopes: .../auth/userinfo.email, .../auth/userinfo.profile

## Building web (nextjs)

Frontend is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

Run the development server:

```bash
pnpm --dir ./nextjs dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Building backend (Golang)

```bash
cd elo-web-service
go run . --config-path ./config/config.docker.yaml
```

## Hosting (NixOS)

### Flake (recommended)

```bash
nix build                # build elo-web-service binary
nix flake check          # evaluate all outputs + run NixOS integration test in VM
nix flake show           # list all flake outputs

nix flake lock           # pin dependencies (commit flake.lock afterwards)
nix flake update         # update all inputs to latest
```

### Updating the dev environment

`devenv.lock` pins the devenv inputs (nixpkgs channel, gomod2nix) and is committed. After editing `devenv.nix`/`devenv.yaml`, the lock updates automatically on the next `devenv shell`; to bump pinned inputs explicitly:

```bash
devenv update   # re-pin devenv.yaml inputs, commit devenv.lock afterwards
```

### Updating Go dependencies

After any `go get` / `go mod tidy`, regenerate the dependency lock for Nix:

```bash
cd elo-web-service
go mod tidy
gomod2nix generate        # updates gomod2nix.toml
```

Commit `go.mod`, `go.sum`, and `gomod2nix.toml` together. The Nix build will fail
if `gomod2nix.toml` is out of sync with `go.mod`.

**First-time setup** (if `gomod2nix.toml` doesn't exist yet):
```bash
devenv shell              # enter shell — gomod2nix is available here
cd elo-web-service && gomod2nix generate
```

### Legacy (without flake)

Check syntax of nix module:
```bash
cd nix
nix-instantiate --strict test-syntax.nix
```

Run integration test in virtual machine (requires a pre-built package):
```bash
cd nix
nix-build test-integration.nix --arg elo-web-service-pkg "$(nix build --print-out-paths)"
```

### NixOS module deployment

The flake exposes a NixOS module as `nixosModules.default`. Add it to your system flake:

```nix
# flake.nix on the target host
{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    elo.url     = "github:tolyandre/elo";
  };

  outputs = { nixpkgs, elo, ... }: {
    nixosConfigurations.myhost = nixpkgs.lib.nixosSystem {
      system = "x86_64-linux";
      modules = [
        elo.nixosModules.default
        ./configuration.nix
      ];
    };
  };
}
```

Configure the service in `configuration.nix`:

```nix
services.elo-web-service = {
  enable = true;

  # File with secrets — must NOT be in the Nix store
  secrets-env-file = "/run/secrets/elo-web-service.env";

  config = {
    address = "localhost:8080";

    oauth2_auth_uri     = "https://accounts.google.com/o/oauth2/v2/auth";
    oauth2_token_uri    = "https://oauth2.googleapis.com/token";
    oauth2_userinfo_uri = "https://www.googleapis.com/oauth2/v3/userinfo";
    oauth2_redirect_uri = "https://example.com/sessions/oauth/google";

    frontend_uri       = "https://example.com";
    cookie_ttl_seconds = 86400;

    postgres.enableLocalDatabase = true;  # provisions a local PostgreSQL instance
  };
};
```

The `secrets-env-file` must contain:

```env
ELO_WEB_SERVICE_OAUTH2_CLIENT_ID=<Google OAuth2 client ID>
ELO_WEB_SERVICE_OAUTH2_CLIENT_SECRET=<Google OAuth2 client secret>
ELO_WEB_SERVICE_COOKIE_JWT_SECRET=<random secret for JWT signing, 32+ characters>
```

Store it outside the Nix store (e.g. via [sops-nix](https://github.com/Mic92/sops-nix), [agenix](https://github.com/ryantm/agenix), or a manually provisioned file with restricted permissions).

#### Module options

| Option | Default | Description |
|--------|---------|-------------|
| `config.address` | `"localhost:8080"` | Bind address |
| `config.oauth2_auth_uri` | — | Google OAuth2 auth endpoint |
| `config.oauth2_token_uri` | — | Google OAuth2 token endpoint |
| `config.oauth2_userinfo_uri` | — | Google OAuth2 userinfo endpoint |
| `config.oauth2_redirect_uri` | — | OAuth2 callback URL |
| `config.frontend_uri` | — | Frontend origin (CORS + redirects) |
| `config.cookie_ttl_seconds` | `86400` | Inactivity limit: a session is renewed while the user is active and ends this long after their last request |
| `config.postgres.enableLocalDatabase` | `false` | Provision local PostgreSQL |
| `config.postgres.host` | `"/run/postgresql"` | DB host or Unix socket path |
| `config.postgres.port` | `5432` | DB port |
| `config.postgres.user` | `null` (= service name) | DB user |
| `config.postgres.database` | `null` (= service name) | DB name |

### Caddy integration

`lib.caddySite` generates the Caddyfile directives that reverse-proxy a
`services.elo-web-service` instance and serve a `services.elo-frontend` build
under precise, non-overlapping path matchers. Interpolate it into your Caddy
site block (e.g. `services.caddy.extraConfig`):

```nix
{ config, elo, ... }:
{
  services.caddy.extraConfig = ''
    https://example.com {
      ${elo.lib.caddySite {
        backendAddress = config.services.elo-web-service.instances."elo-web-service".settings.address;
        frontendRoot = config.services.elo-frontend.instances."elo".out;
      }}
    }
  '';
}
```

| Parameter | Default | Description |
|-----------|---------|-------------|
| `name` | `"elo"` | Prefix for the generated matcher names (`@<name>-api`, `@<name>-ui`); must be unique within the site block |
| `basePath` | `"/elo"` | URL path the frontend is served under |
| `apiPath` | `"/elo-web-service"` | URL path the backend API is served under (stripped before proxying) |
| `backendAddress` | — | `host:port` of the backend instance (required) |
| `frontendRoot` | — | The static frontend directory (`services.elo-frontend.instances.<name>.out`) (required) |
| `siteAddresses` | `[]` | When non-empty, the directives are wrapped in a site block with these verbatim Caddy site addresses |
| `extraDirectives` | `""` | Extra Caddyfile directives appended inside the block |

## Database (Postgres)

### Prepare a test database

Creating a user for testing:

```sql
CREATE ROLE "elo-web-service-test" WITH LOGIN;
GRANT ALL PRIVILEGES ON DATABASE "elo-web-service-test" to "elo-web-service-test";
GRANT ALL ON SCHEMA public TO "elo-web-service-test";
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO "elo-web-service-test";
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO "elo-web-service-test";
```

## Apply migrations

```bash
cd elo-web-service
set -a && source .env && set +a && go run . --config-path ./config/config.dev.yaml --migrate-db
```

Or apply migrations using vscode, see [.vscode/launch.json](.vscode/launch.json).

