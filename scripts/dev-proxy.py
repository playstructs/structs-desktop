#!/usr/bin/env python3
"""The working tree's Console on the running app's data.

    python3 scripts/dev-proxy.py [port] [--acts]        (default port 8421)

The app's web board serves the frontend that was built INTO it, so a change to
frontend/ only shows after a new signed build. This serves frontend/ from disk
under /board/ and passes /board/invoke/* and /board/events on to the app, so a
JS or CSS change is one reload away. Rust changes still need a build.

Needs the app running with its web board on. The app's address and token come
from the repo's .mcp.json; the token is added here and never reaches the page.
Listens on 127.0.0.1 only, and refuses pages of other origins: anything that
can reach it acts as you.

The data is a real account, so only commands that read (READS) get through.
--acts lets everything through, signing included: use it only when the account's
owner has asked for that act.
"""
import http.client
import json
import mimetypes
import os
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

ROOT = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
WEB = os.path.join(ROOT, "frontend")
ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
PORT = int(ARGS[0]) if ARGS else 8421
ALLOW_ACTS = "--acts" in sys.argv
OWN_ORIGINS = {f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"}
OWN_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
# What --acts is not needed for: commands that only read or plan. A list of what
# is allowed, not of what is refused: a command nobody has put here (a new one, or
# one whose name hides that it mints or signs) is refused.
READS = {
    *("mcp_" + n for n in """
alpha_days alpha_stores chain_pace access access_player access_preview access_station agent_tasks allocation_preview allocations
armada_structs assignment_trace behaviour_from_layout behaviour_preview board_prices build_preview callsign_get
chain_act_preview chronicle collect_retained_preview config_bundle contest devices diplomacy doctrine doctrine_by_us
depot depot_preview depots
doctrine_decisions doctrine_fights doctrine_pick_replay doctrine_replay doctrine_versions energy feed_lines founders
game_stats_snapshot grass_history grass_pulse grass_recent grid grid_preview grid_station grid_stations guard_web
guild_command guild_raiders harm health held_guilds hits_us in_reach infusion_preview infusions inventory
inventory_history invite_accounts invite_lookup invite_state invites latest_sweep member_preview needs_you notify_routes
object_records orders_history orders_status owner_preview planet_names player_detail player_profile player_search
power_ask_preview power_ask_state power_losses power_outlook power_overview power_rented profiles_get proof_outlook proof_worth proofs_kept
protect
raid_log raid_race raid_replay raid_state raids rally_activity rally_tally replicate_status rival role_pfp_get roster
send_lookup sequence_report service_record raid_sides siege_plan signer_for status ticket_preview token_holders transfer_preview
tray_catalogue tx_snapshot ui_prefs vplayer_list war_bundle war_plan_preview war_targets work
    """.split()),
    *("terminal_" + n for n in """
achievements agreement_terms agreements attempt_followups chart_catalog chart_series charts contribution_estimate
contribution_source contribution_sources energy fleet_where found_guild_preview found_plan_get found_plan_preview
guild_admin_overview guild_admin_preview guild_bank_history guild_bank_quote guild_banks guild_door guild_inbox
guild_members guild_membership influence influence_hunt influence_me influence_planet influence_tape influence_territory
interval_attempts market onboarding ore_radar provider_preview providers rank_quote rental_history replication
substation_preview substations tearsheet tx_receipt
    """.split()),
    *"""
desktop_account_context events_listening get_guild_configs list_hash_tasks remote_image sound_bytes sound_config_get
updater_supported viz_day viz_flow viz_health viz_pulse viz_record viz_timeline viz_wall crew_list crew_links crew_ledger
matrix_status matrix_state matrix_unread matrix_refs desktop_guild_mark
system_signed_day system_signed_rows system_told metrics_people metrics_person
    mcp_order_pace mcp_order_players mcp_order_hours mcp_order_outlook mcp_proof_outlook mcp_proofs_kept mcp_depot
    """.split(),
}


def upstream():
    """(host, port, authorization) of the running app, from .mcp.json."""
    with open(os.path.join(ROOT, ".mcp.json")) as f:
        servers = json.load(f).get("mcpServers", {})
    for s in servers.values():
        u = urlsplit(s.get("url", ""))
        auth = {k.lower(): v for k, v in s.get("headers", {}).items()}.get("authorization")
        if u.hostname in ("127.0.0.1", "localhost") and auth:
            return u.hostname, u.port or 80, auth
    raise SystemExit("no local Structs server with a token in .mcp.json")


HOST, UPORT, AUTH = upstream()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def answer(self, code, body=b"", kind="text/plain; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def ours(self):
        """Only this proxy's own pages may use it: a site you visit must not be able to."""
        origin = self.headers.get("Origin")
        return self.headers.get("Host") in OWN_HOSTS and (origin is None or origin in OWN_ORIGINS)

    def do_GET(self):
        if not self.ours():
            return self.answer(403, b"not from here")
        path = unquote(urlsplit(self.path).path)
        if path == "/board/events":
            return self.forward("GET")
        if path in ("/", "/board", "/board/"):
            self.send_response(302)
            self.send_header("Location", "/board/console/index.html")
            self.send_header("Content-Length", "0")
            return self.end_headers()
        if not path.startswith("/board/"):
            return self.answer(404, b"not found")
        file = os.path.realpath(os.path.join(WEB, path[len("/board/"):]))
        if not file.startswith(WEB + os.sep) or not os.path.isfile(file):
            return self.answer(404, b"not found")
        with open(file, "rb") as f:
            body = f.read()
        kind = mimetypes.guess_type(file)[0] or "application/octet-stream"
        if file.endswith(".css"):  # the same rebasing as web_board.rs `rebase_css_urls`
            body = re.sub(rb"""url\((["']?)/(?!/)""", rb"url(\1/board/", body)
        if kind.startswith("text/") or kind.endswith("javascript"):
            kind += "; charset=utf-8"
        self.answer(200, body, kind)

    def do_POST(self):
        # Read first, whatever the answer: a body left unread is taken for the next request on the connection.
        self.body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if not self.ours():
            return self.answer(403, b"not from here")
        path = urlsplit(self.path).path
        if not path.startswith("/board/invoke/"):
            return self.answer(404, b"not found")
        name = path[len("/board/invoke/"):]
        if not ALLOW_ACTS and name not in READS:
            print("refused", name, flush=True)
            return self.answer(403, f"{name}: refused, the dev proxy is read-only".encode())
        self.forward("POST")

    def forward(self, method):
        body = self.body if method == "POST" else None
        up = http.client.HTTPConnection(HOST, UPORT, timeout=None if method == "GET" else 180)
        try:
            up.request(method, self.path, body, {
                "Authorization": AUTH,
                "Content-Type": self.headers.get("Content-Type", "application/json"),
                "Accept": self.headers.get("Accept", "*/*"),
            })
            r = up.getresponse()
            if method == "POST":
                return self.answer(r.status, r.read(), r.getheader("Content-Type", "application/json"))
            # The event stream: passed on as it arrives, until either side goes.
            self.send_response(r.status)
            self.send_header("Content-Type", r.getheader("Content-Type", "text/event-stream"))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.end_headers()
            self.close_connection = True
            while chunk := r.read1(65536):
                self.wfile.write(chunk)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass
        except OSError as e:
            self.answer(502, f"the app did not answer on {HOST}:{UPORT}: {e}".encode())
        finally:
            up.close()


if __name__ == "__main__":
    print(f"http://127.0.0.1:{PORT}/board/ → {HOST}:{UPORT}" + (" (acts ALLOWED: this signs for real)" if ALLOW_ACTS else " (read-only)"), flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
