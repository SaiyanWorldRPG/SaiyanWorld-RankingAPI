require "json"
require "net/http"
require "uri"

API_URL      = "https://saiyanworld-rankingapi-production.up.railway.app/api/ranking"
FILE         = "ranking.json"
TOP_LIMIT    = 50
SYNC_TO_API  = false # Mude para true ou rode com `--sync` para enviar via POST

sync_enabled = SYNC_TO_API || ARGV.include?("--sync")

def build_http(uri)
  http = Net::HTTP.new(uri.host, uri.port)
  http.use_ssl = (uri.scheme == "https")
  http.open_timeout = 10
  http.read_timeout = 10
  http
end

def fetch_ranking(url)
  uri = URI(url)
  res = build_http(uri).request(Net::HTTP::Get.new(uri.request_uri))
  raise "HTTP #{res.code}" unless res.is_a?(Net::HTTPSuccess)

  parsed = JSON.parse(res.body)
  players = parsed.is_a?(Hash) && parsed["players"].is_a?(Hash) ? parsed["players"] : {}
  players.values.select { |p| p.is_a?(Hash) }
end

def post_player(url, player)
  uri = URI(url)
  req = Net::HTTP::Post.new(uri.request_uri, {
    "Content-Type" => "application/json",
    "Accept"       => "application/json",
    "User-Agent"   => "SaiyanWorld-RankingSync/1.0"
  })

  payload = {
    "player_id"   => player["player_id"].to_s.strip,
    "player_name" => player["player_name"].to_s.strip,
    "score"       => player["score"].to_i,
    "outfit"      => player["outfit"].to_i,
    "timestamp"   => player["timestamp"] || Time.now.utc.strftime("%Y-%m-%dT%H:%M:%SZ")
  }
  req.body = JSON.generate(payload)

  res = build_http(uri).request(req)
  unless res.is_a?(Net::HTTPSuccess)
    raise "HTTP #{res.code}: #{res.body}"
  end
end

begin
  players_array = fetch_ranking(API_URL)
  players_array.sort_by! { |p| -p["score"].to_i }
  players_array = players_array.first(TOP_LIMIT)

  new_players_hash = {}
  players_array.each_with_index do |player, idx|
    pid = player["player_id"].to_s.strip
    key = pid.empty? ? "anon_#{idx}" : pid
    new_players_hash[key] = player.merge("player_id" => key)
  end

  File.write(FILE, JSON.pretty_generate({ "players" => new_players_hash }))
  puts "Ranking salvo localmente! (#{new_players_hash.size} entradas em #{FILE})"

  if sync_enabled
    puts "Sincronizando #{new_players_hash.size} entradas com a API..."
    ok_count  = 0
    err_count = 0

    new_players_hash.each_value do |player|
      begin
        post_player(API_URL, player)
        ok_count += 1
        sleep(0.15) # Pequena pausa para não sobrecarregar a API / GitHub
      rescue StandardError => e
        err_count += 1
        warn "Falha ao enviar #{player['player_id']}: #{e.message}"
      end
    end

    puts "Sincronização concluída: #{ok_count} enviadas, #{err_count} com erro."
  end
rescue StandardError => e
  abort "Erro no processo de ranking: #{e.message}"
end
