require "json"
require "net/http"
require "uri"
require "time"

webhook_url       = ENV["DISCORD_WEBHOOK_URL"].to_s.strip
ranking_file      = ENV["RANKING_FILE"] || "ranking.json"
prev_ranking_file = ENV["PREV_RANKING_FILE"].to_s.strip
top_limit         = (ENV["TOP_LIMIT"] || "15").to_i.clamp(1, 50)

abort "DISCORD_WEBHOOK_URL não configurado." if webhook_url.empty?
abort "Arquivo #{ranking_file} não encontrado." unless File.exist?(ranking_file)

def entry_key(entry)
  entry[:id].empty? ? "name:#{entry[:name].downcase}" : "id:#{entry[:id]}"
end

def extract_top(path, limit)
  return [] if path.nil? || path.empty? || !File.exist?(path)

  raw = JSON.parse(File.read(path, encoding: "UTF-8"))
  players_hash = raw.is_a?(Hash) && raw["players"].is_a?(Hash) ? raw["players"] : {}

  players_hash.values
              .select { |p| p.is_a?(Hash) }
              .sort_by { |p| -p["score"].to_i }
              .first(limit)
              .each_with_index.map do |p, idx|
    pid   = p["player_id"].to_s.strip
    name  = p["player_name"].to_s.strip
    name  = "Jogador" if name.empty?
    score = p["score"].to_i
    {
      pos:   idx + 1,
      id:    pid,
      name:  name,
      score: score
    }
  end
end

def build_change_summary(current_top, previous_top)
  return [] if previous_top.empty?

  prev_by_key = {}
  previous_top.each { |e| prev_by_key[entry_key(e)] = e }

  highlights = []

  current_top.each do |curr|
    prev = prev_by_key[entry_key(curr)]

    if prev.nil?
      highlights << "Novo no Top: **#{curr[:name]}** em **##{curr[:pos]}** (`#{curr[:score]}` pts)"
      next
    end

    pos_diff   = prev[:pos] - curr[:pos]     # > 0 significa que subiu (ex: de #5 para #2 => +3)
    score_diff = curr[:score] - prev[:score] # > 0 significa que ganhou pontos

    if pos_diff > 0 && score_diff > 0
      highlights << "**#{curr[:name]}** subiu para **##{curr[:pos]}** (+#{pos_diff} pos, `+#{score_diff}` pts)"
    elsif pos_diff > 0
      highlights << "**#{curr[:name]}** subiu para **##{curr[:pos]}** (+#{pos_diff} pos)"
    elsif score_diff > 0
      highlights << "**#{curr[:name]}** aumentou o score (`+#{score_diff}` pts em **##{curr[:pos]}**)"
    end
  end

  highlights.first(8)
end

current_top = extract_top(ranking_file, top_limit)
changes = []

if !prev_ranking_file.empty? && File.exist?(prev_ranking_file)
  previous_top = extract_top(prev_ranking_file, top_limit)

  norm_curr = current_top.map { |e| [e[:pos], e[:id], e[:name], e[:score]] }
  norm_prev = previous_top.map { |e| [e[:pos], e[:id], e[:name], e[:score]] }

  if norm_curr == norm_prev
    puts "Sem mudança real no Top #{top_limit}. Envio ao Discord ignorado."
    exit 0
  end

  changes = build_change_summary(current_top, previous_top)
end

lines = current_top.map do |entry|
  "**##{entry[:pos]}** — #{entry[:name]} (`#{entry[:score]}` pts)"
end

embed = {
  "title"       => "Ranking Global — Top #{current_top.size}",
  "description" => lines.empty? ? "Nenhum jogador no ranking." : lines.join("\n"),
  "color"       => 16766720,
  "timestamp"   => Time.now.utc.iso8601
}

unless changes.empty?
  embed["fields"] = [
    {
      "name"   => "Mudanças no Top",
      "value"  => changes.join("\n"),
      "inline" => false
    }
  ]
end

payload = { "embeds" => [embed] }

uri  = URI.parse(webhook_url)
http = Net::HTTP.new(uri.host, uri.port)
http.use_ssl = true
http.open_timeout = 10
http.read_timeout = 10

req = Net::HTTP::Post.new(uri.request_uri, {
  "Content-Type" => "application/json",
  "User-Agent"   => "SaiyanWorld-RankingBot/1.0"
})
req.body = JSON.generate(payload)

res = http.request(req)
unless res.code.to_i >= 200 && res.code.to_i < 300
  abort "Erro ao enviar para o Discord (HTTP #{res.code}): #{res.body}"
end

puts "Mudança detectada no Top #{top_limit}! Ranking publicado no Discord."
