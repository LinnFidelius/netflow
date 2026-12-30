#!/bin/bash
# Legt den Projektordner fuer Akvorado auf der NAS an, startet noch nichts.
mkdir -p /volume2/docker/akvorado/config
cd /volume2/docker/akvorado
cat > config/akvorado.yaml <<'EOF'
# Akvorado – Auswertung des Internetverkehrs aus den NetFlow-Daten der UDM SE

kafka:                              # Zwischenspeicher zwischen Empfang und Datenbank
  topic: flows
  brokers:
    - kafka:9092
  topic-configuration:
    num-partitions: 1
    replication-factor: 1
    config-entries:
      segment.bytes: 104857600      # 100 MB je Datei
      retention.ms: 86400000        # höchstens 1 Tag puffern
      cleanup.policy: delete
      compression.type: producer

clickhousedb:                       # Adresse der Datenbank
  servers:
    - clickhouse:9000

clickhouse:
  orchestrator-url: http://akvorado-orchestrator:8080
  resolutions:                      # Aufbewahrung, ttl 0 = unbegrenzt
    - interval: 0                   # jede einzelne Verbindung
      ttl: 0
    - interval: 1m                  # Minutenwerte: 1 Woche
      ttl: 168h
    - interval: 5m                  # 5-Minuten-Werte: 3 Monate
      ttl: 2160h
    - interval: 1h                  # Stundenwerte
      ttl: 0

inlet:                              # Empfang der Daten von der UDM
  flow:
    inputs:
      - type: udp
        decoder: netflow
        listen: :2055
        workers: 1
        receive-buffer: 212992

outlet:                             # Anreichern und in die Datenbank schreiben
  geoip:                            # Anbieter und Land zu jeder Adresse
    optional: true
    asn-database:
      - /usr/share/GeoIP/asn.mmdb
    geo-database:
      - /usr/share/GeoIP/country.mmdb
  networks:                         # eigene Netze benennen
    networks:
      192.168.1.0/24:
        name: Default
        role: intern
      192.168.10.0/24:
        name: Heimnetz
        role: intern
      192.168.20.0/24:
        name: IoT
        role: intern
      192.168.30.0/24:
        name: Gastnetz
        role: intern
      192.168.40.0/24:
        name: VM
        role: intern
  metadata:
    providers:
      - type: static                # feste Angaben statt Abfrage per SNMP
        exporters:
          "::/0":                   # einziger Absender ist die UDM
            name: UDM-SE
            default:
              name: unbekannt
              description: noch nicht zugeordnet
              speed: 10000
  core:
    default-sampling-rate: 1        # Sampling ist in der UDM aus

console:                            # Weboberfläche
  schema:
    enabled:
      - TCPFlags
  homepage-top-widgets: [src-as, src-country, dst-as, dst-country, protocol]
  homepage-top-widgets-filter: DstNetRole = "intern"
  homepage-graph-filter: DstNetRole = "intern"
  default-visualize-options:        # Startansicht: Downloads je Anbieter
    graph-type: stacked
    start: 6 hours ago
    end: now
    filter: DstNetRole = "intern"
    dimensions:
      - SrcAS
    limit: 10
EOF

cat > config/clickhouse.xml <<'EOF'
<!-- ClickHouse sparsam betreiben: Speicher begrenzen, interne Messprotokolle abschalten -->
<clickhouse>
  <max_server_memory_usage>3221225472</max_server_memory_usage>
  <mark_cache_size>268435456</mark_cache_size>
  <logger><level>warning</level><size>10M</size><count>2</count></logger>
  <asynchronous_metric_log remove="1"/>
  <metric_log remove="1"/>
  <trace_log remove="1"/>
  <text_log remove="1"/>
  <query_thread_log remove="1"/>
  <query_metric_log remove="1"/>
  <query_views_log remove="1"/>
  <processors_profile_log remove="1"/>
  <latency_log remove="1"/>
  <part_log remove="1"/>
  <query_log><ttl>event_date + INTERVAL 7 DAY DELETE</ttl></query_log>
</clickhouse>
EOF

cat > compose.yaml <<'EOF'
# Akvorado – Statistik des Internetverkehrs (NetFlow der UDM SE)
name: akvorado

services:
  kafka:                            # Zwischenspeicher
    image: apache/kafka:4.3.2
    container_name: akvorado-kafka
    restart: unless-stopped
    mem_limit: 1g
    environment:
      KAFKA_HEAP_OPTS: "-Xms256m -Xmx512m"
      KAFKA_NODE_ID: 1
      KAFKA_PROCESS_ROLES: controller,broker
      KAFKA_CONTROLLER_QUORUM_VOTERS: 1@kafka:9093
      KAFKA_LISTENERS: CLIENT://:9092,CONTROLLER://:9093
      KAFKA_LISTENER_SECURITY_PROTOCOL_MAP: CLIENT:PLAINTEXT,CONTROLLER:PLAINTEXT
      KAFKA_ADVERTISED_LISTENERS: CLIENT://kafka:9092
      KAFKA_CONTROLLER_LISTENER_NAMES: CONTROLLER
      KAFKA_INTER_BROKER_LISTENER_NAME: CLIENT
      KAFKA_DELETE_TOPIC_ENABLE: "true"
      KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: 1
      KAFKA_OFFSETS_TOPIC_NUM_PARTITIONS: 1
      KAFKA_TRANSACTION_STATE_LOG_MIN_ISR: 1
      KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR: 1
      KAFKA_SHARE_COORDINATOR_STATE_TOPIC_REPLICATION_FACTOR: 1
      KAFKA_SHARE_COORDINATOR_STATE_TOPIC_MIN_ISR: 1
      KAFKA_LOG_DIRS: /var/lib/kafka/data
    volumes:
      - kafka:/var/lib/kafka/data
    healthcheck:
      # nur Port prüfen: startet nicht bei jeder Prüfung ein eigenes Java
      test: ["CMD-SHELL", "nc -z kafka 9092"]
      interval: 20s
      retries: 10

  redis:                            # Cache der Weboberfläche
    image: valkey/valkey:9.1
    container_name: akvorado-redis
    restart: unless-stopped
    mem_limit: 256m
    healthcheck:
      test: ["CMD-SHELL", "valkey-cli ping | grep -q PONG"]
      interval: 20s

  clickhouse:                       # Datenbank
    image: clickhouse/clickhouse-server:26.8
    container_name: akvorado-clickhouse
    restart: unless-stopped
    mem_limit: 4g
    stop_grace_period: 30s
    cap_add:
      - SYS_NICE
    environment:
      CLICKHOUSE_INIT_TIMEOUT: 60
      CLICKHOUSE_SKIP_USER_SETUP: 1
    volumes:
      - clickhouse:/var/lib/clickhouse
      - ./config/clickhouse.xml:/etc/clickhouse-server/config.d/akvorado.xml:ro
    healthcheck:
      test: ["CMD", "wget", "-T", "1", "--spider", "--no-proxy", "-q", "http://127.0.0.1:8123/ping"]
      interval: 20s
      retries: 10

  geoip:                            # Anbieter- und Länderliste von ipinfo.io, alle 48 Stunden neu
    image: quay.io/akvorado/ipinfo-geoipupdate:latest
    container_name: akvorado-geoip
    restart: unless-stopped
    mem_limit: 128m
    environment:
      IPINFO_TOKEN: a2632ea59736c7  # öffentlicher Schlüssel des Akvorado-Projekts
      IPINFO_DATABASES: country asn
      UPDATE_FREQUENCY: 48h
    volumes:
      - geoip:/data

  akvorado-orchestrator:            # verteilt die Konfiguration, legt die Tabellen an
    image: quay.io/akvorado/akvorado:2026.12.0
    container_name: akvorado-orchestrator
    restart: unless-stopped
    mem_limit: 512m
    command: orchestrator /etc/akvorado/akvorado.yaml
    depends_on:
      kafka:
        condition: service_healthy
    volumes:
      - ./config:/etc/akvorado:ro

  akvorado-inlet:                   # nimmt die Daten der UDM an
    image: quay.io/akvorado/akvorado:2026.12.0
    container_name: akvorado-inlet
    restart: unless-stopped
    mem_limit: 256m
    command: inlet http://akvorado-orchestrator:8080
    depends_on:
      akvorado-orchestrator:
        condition: service_healthy
      kafka:
        condition: service_healthy
    ports:
      - "2055:2055/udp"             # NetFlow von der UDM

  akvorado-outlet:                  # ergänzt Anbieter und Land, schreibt in die Datenbank
    image: quay.io/akvorado/akvorado:2026.12.0
    container_name: akvorado-outlet
    restart: unless-stopped
    mem_limit: 768m
    stop_grace_period: 30s
    command: outlet http://akvorado-orchestrator:8080
    depends_on:
      akvorado-orchestrator:
        condition: service_healthy
      kafka:
        condition: service_healthy
      clickhouse:
        condition: service_healthy
    environment:
      AKVORADO_CFG_OUTLET_METADATA_CACHEPERSISTFILE: /run/akvorado/metadata.cache
      AKVORADO_CFG_OUTLET_FLOW_STATEPERSISTFILE: /run/akvorado/flow.state
    volumes:
      - outlet:/run/akvorado
      - geoip:/usr/share/GeoIP:ro

  akvorado-console:                 # Weboberfläche
    image: quay.io/akvorado/akvorado:2026.12.0
    container_name: akvorado-console
    restart: unless-stopped
    mem_limit: 512m
    command: console http://akvorado-orchestrator:8080
    depends_on:
      akvorado-orchestrator:
        condition: service_healthy
      redis:
        condition: service_healthy
      clickhouse:
        condition: service_healthy
    environment:
      AKVORADO_CFG_CONSOLE_DATABASE_DSN: /run/akvorado/console.sqlite
      AKVORADO_CFG_CONSOLE_BRANDING: "false"
    volumes:
      - console:/run/akvorado
    ports:
      - "8098:8080"                 # http://192.168.10.223:8098

volumes:
  kafka:
  clickhouse:                       # die eigentliche Statistik
  geoip:
  outlet:
  console:                          # gespeicherte Filter
EOF

chmod -R u+rwX,go+rX,go-w /volume2/docker/akvorado
echo "--- Dateien"
find /volume2/docker/akvorado -type f -exec wc -l {} +
echo "--- Konfiguration (leer = in Ordnung)"
docker compose -f /volume2/docker/akvorado/compose.yaml config -q
echo "--- Ports 2055 und 8098 belegt? (leer = frei)"
netstat -tuln | grep -E ":(2055|8098) "
echo fertig
