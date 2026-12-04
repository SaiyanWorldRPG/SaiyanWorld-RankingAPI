require "json"
require "net/http"
require "uri"

WEBHOOK_URL = ENV["DISCORD_WEBHOOK_URL"] || "https://discord.com/api/webhooks/SEU_ID/SEU_TOKEN"
RANKING_FILE = "ranking.json"
TOP_N = 10

abort "Configure DISCORD_WEBHOOK_URL antes de rodar." if WEBHOOK_URL.nil? || WEBHOOK_URL.include?("SEU_ID")

raw = JSON.parse(File.read(RANKING_FILE, encoding: "UTF-8"))
players = (raw["players"] || {}).values.select { |p| p.is_a?(Hash) }
top = players.sort_by { |p| -p["score"].to_i }.first(TOP_N)

lines = top.each_with_index.map do |p, idx|
  medal = case idx
          when 0 then "1."
          when 1 then "2."
          when 2 then "3."
          else "#{idx + 1}."
          end
  name  = p["player_name"].to_s.strip
  score = p["score"].to_i
  "**#{medal} #{name}** — `#{score}` pts"
end

payload = {
  "embeds" => [
    {
      "title"       => "Ranking Global — Top #{top.size}",
      "description" => lines.empty? ? "Nenhum jogador registrado." : lines.join("\n"),
      "color"       => 16766720, # Dourado (#FFD700)
      "timestamp"   => Time.now.utc.iso8601
    }
  ]
}

uri  = URI(WEBHOOK_URL)
http = Net::HTTP.new(uri.host, uri.port)
http.use_ssl = true

req = Net::HTTP::Post.new(uri.request_uri, { "Content-Type" => "application/json" })
req.body = JSON.generate(payload)

res = http.request(req)
if res.code.to_i >= 200 && res.code.to_i < 300
  puts "Ranking enviado ao Discord com sucesso!"
else
  abort "Falha ao enviar ao Discord (HTTP #{res.code}): #{res.body}"
end
