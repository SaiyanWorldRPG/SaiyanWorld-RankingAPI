require "json"
require "net/http"
require "uri"

API_URL  = "https://saiyanworld-rankingapi-production.up.railway.app/api/ranking"
FILE     = "ranking.json"
TOP_LIMIT = 50 # Altere para 15 se quiser limitar a 15 entradas

uri = URI(API_URL)
http = Net::HTTP.new(uri.host, uri.port)
http.use_ssl = (uri.scheme == "https")
http.open_timeout = 10
http.read_timeout = 10

response = http.request(Net::HTTP::Get.new(uri.request_uri))
unless response.is_a?(Net::HTTPSuccess)
  abort "Falha ao consultar API: HTTP #{response.code}"
end

data = JSON.parse(response.body)
players_hash = data.is_a?(Hash) && data["players"].is_a?(Hash) ? data["players"] : {}

players_array = players_hash.values.select { |p| p.is_a?(Hash) }
players_array.sort_by! { |p| -p["score"].to_i }
players_array = players_array.first(TOP_LIMIT)

new_players_hash = {}
players_array.each_with_index do |player, idx|
  pid = player["player_id"].to_s.strip
  key = pid.empty? ? "anon_#{idx}" : pid
  new_players_hash[key] = player.merge("player_id" => key)
end

File.write(FILE, JSON.pretty_generate({ "players" => new_players_hash }))
puts "Ranking atualizado com sucesso! (#{new_players_hash.size} entradas salvas em #{FILE})"
