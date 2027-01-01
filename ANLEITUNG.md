# Netflow

Zeigt, welche Geräte im Heimnetz wann mit wem im Internet sprechen und wie viel sie dabei übertragen.

## Aufbau
1. Das Gateway (UDM SE) schickt NetFlow (IPFIX, Port 2055) an Akvorado auf der NAS. Akvorado ergänzt Anbieter und Land und speichert in ClickHouse.
2. Diese App liest ClickHouse (Port 8123, Benutzer `netflow`, nur lesen) und UniFi (API-Schlüssel, nur lesen) für Namen, Netze und Live-Raten.
3. Das NAS schickt optional seine Protokolle per Syslog (Port 5514). Die App braucht dafür keinen Zugang zum NAS.
4. AdGuard Home liefert optional die Domains: Die App liest alle 30 Sekunden das Anfragenprotokoll (nur lesen) und hebt die Zuordnung Gerät, Adresse, Domain dauerhaft auf.
5. Eigene Daten der App (`data/`): Konto, Einstellungen, eigene Gerätenamen, Domains. Zugangsdaten sind verschlüsselt.

## Einrichten
1. NAS: `nas/akvorado-zugang.sh` ausführen. Es sichert die Datenbank mit Passwörtern und gibt das Passwort für die App aus.
2. App: `docker compose up -d --build`, danach Passwort setzen (siehe unten).
3. In der App unter Mehr › Einstellungen › Verwaltung › Verbindungen das Datenbank-Passwort und den UniFi-API-Schlüssel eintragen.
4. Protokolle vom NAS (optional, damit Sicherungen, Anmeldungen und Dateien erkannt werden): DSM › Protokoll-Center › Protokoll senden, Server = Adresse dieses Servers, Port 5514, TCP, Format BSD (RFC 3164), ohne SSL. Unter Protokollfilter Verbindung, File Station Protokoll und Hyper Backup mit allen Prioritäten ab „Info“ wählen. In File Station unter Einstellungen das Protokoll einschalten.
5. Domains (optional): unter Mehr › Einstellungen › Verwaltung › Verbindungen ein oder zwei AdGuard Home mit Name und Passwort eintragen. Dort muss das Anfragenprotokoll eingeschaltet und „Client-IP-Adressen anonymisieren“ ausgeschaltet sein.

## Hilfe bei Problemen
1. Passwort vergessen: `docker exec -it netflow node server/konto.js passwort Linn`
2. Keine neuen Daten: auf der NAS im Container Manager das Projekt `akvorado` prüfen.

## Grenzen
1. Verkehr zwischen eigenen Netzen meldet das Gateway nicht.
2. NetFlow enthält nur IP-Adressen. Domains gibt es nur für Geräte, die AdGuard Home als DNS nutzen, und erst ab dem Verbinden. Teilen sich mehrere Domains eine Adresse, zählt die zuletzt abgefragte.
3. Gerätenamen hängen an der aktuellen IP-Adresse. Wechselt eine Adresse das Gerät, erscheinen ältere Daten unter dem neuen Namen.
