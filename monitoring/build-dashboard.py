#!/usr/bin/env python3
"""Génère dashboard-shopcrm.json puis dashboard-configmap.yaml (importé automatiquement par Grafana)."""
import json, pathlib

DS = {"type": "prometheus", "uid": "prometheus"}
NS = 'namespace="shop"'
panels, next_id = [], [1]

def panel(kind, title, exprs, x, y, w, h, unit=None, desc="", legend=None, extra=None):
    p = {
        "id": next_id[0], "type": kind, "title": title, "description": desc, "datasource": DS,
        "gridPos": {"x": x, "y": y, "w": w, "h": h},
        "targets": [{"refId": chr(65 + i), "datasource": DS, "expr": e, "legendFormat": l, "range": True}
                    for i, (e, l) in enumerate(exprs)],
        "fieldConfig": {"defaults": {"unit": unit or "short"}, "overrides": []},
        "options": {},
    }
    if kind == "timeseries":
        p["fieldConfig"]["defaults"]["custom"] = {"fillOpacity": 15, "lineWidth": 2, "showPoints": "never"}
        p["options"] = {"legend": {"displayMode": "list", "placement": "bottom"}, "tooltip": {"mode": "multi"}}
    if kind == "stat":
        p["options"] = {"reduceOptions": {"calcs": ["lastNotNull"]}, "colorMode": "value", "graphMode": "area", "textMode": "value"}
    if extra:
        for k, v in extra.items():
            p.setdefault(k, {}).update(v) if isinstance(v, dict) else p.__setitem__(k, v)
    next_id[0] += 1
    panels.append(p)

def row(title, y):
    panels.append({"id": next_id[0], "type": "row", "title": title, "collapsed": False,
                   "gridPos": {"x": 0, "y": y, "w": 24, "h": 1}, "panels": []})
    next_id[0] += 1

# ---- Ligne 1 : activité métier ----
row("Activité e-commerce", 0)
panel("stat", "Commandes sur la période", [("round(sum(increase(shop_orders_created_total[$__range])))", "")],
      0, 1, 5, 5, desc="Compteur shop_orders_created_total (service commandes), cumulé sur la période affichée")
panel("stat", "Chiffre d'affaires sur la période", [("sum(increase(shop_orders_amount_euros_total[$__range]))", "")],
      5, 1, 5, 5, unit="currencyEUR")
panel("stat", "Paiements refusés", [('round(sum(increase(shop_payments_total{result="declined"}[$__range])))', "")],
      10, 1, 4, 5, extra={"fieldConfig": {"defaults": {"unit": "short", "color": {"mode": "fixed", "fixedColor": "red"}}}})
panel("stat", "Clients mis à jour (CRM)", [('round(sum(increase(crm_events_processed_total{result="ok"}[$__range])))', "")],
      14, 1, 5, 5, desc="Événements order.created consommés par le CRM via RabbitMQ")
panel("stat", "Pods applicatifs Running", [(f'sum(kube_pod_status_phase{{{NS},phase="Running"}})', "")],
      19, 1, 5, 5, extra={"fieldConfig": {"defaults": {"unit": "short", "color": {"mode": "fixed", "fixedColor": "green"}}}})
panel("timeseries", "Commandes par minute", [("sum(rate(shop_orders_created_total[2m])) * 60", "commandes / min")],
      0, 6, 12, 8)
panel("timeseries", "Paiements par minute", [("sum by (result) (rate(shop_payments_total[2m])) * 60", "{{result}}")],
      12, 6, 12, 8)

# ---- Ligne 2 : CRM et fidélité ----
SEG_COLORS = {"VIP": "purple", "Fidèle": "blue", "Nouveau": "gray"}
row("CRM : segments et réductions de fidélité", 14)
panel("piechart", "Clients par segment", [("max by (segment) (crm_customers)", "{{segment}}")], 0, 15, 6, 8,
      desc="Jauge crm_customers (service CRM), recalculée en base à chaque scrape. max car les 2 réplicas lisent la même base. "
           "VIP : >= 500 EUR dépensés ; Fidèle : >= 3 commandes ; Nouveau : les autres",
      extra={"options": {"reduceOptions": {"calcs": ["lastNotNull"]}, "pieType": "donut",
                         "legend": {"displayMode": "table", "placement": "right", "values": ["value"]}},
             "fieldConfig": {"defaults": {"unit": "short"}, "overrides": [
                 {"matcher": {"id": "byName", "options": k},
                  "properties": [{"id": "color", "value": {"mode": "fixed", "fixedColor": v}}]} for k, v in SEG_COLORS.items()]}})
panel("stat", "Réductions accordées sur la période", [("round(sum(increase(shop_discounts_total[$__range])))", "")],
      6, 15, 5, 4, desc="Commandes ayant reçu -10 % (Fidèle) ou -15 % (VIP), appliqué par le service commandes sur recommandation du CRM",
      extra={"fieldConfig": {"defaults": {"unit": "short", "color": {"mode": "fixed", "fixedColor": "green"}}}})
panel("stat", "Montant des réductions sur la période", [("sum(increase(shop_discount_amount_euros_total[$__range]))", "")],
      6, 19, 5, 4, unit="currencyEUR",
      extra={"fieldConfig": {"defaults": {"unit": "currencyEUR", "color": {"mode": "fixed", "fixedColor": "green"}}}})
panel("timeseries", "Réductions par minute (par code promo)", [("sum by (code) (rate(shop_discounts_total[2m])) * 60", "{{code}}")],
      11, 15, 8, 8)
panel("stat", "Commandes sans réduction (CRM indisponible)", [("round(sum(increase(shop_crm_unavailable_total[$__range])))", "")],
      19, 15, 5, 8, desc="Dégradation gracieuse : si le CRM ne répond pas, la commande passe quand même, sans réduction",
      extra={"fieldConfig": {"defaults": {"unit": "short", "color": {"mode": "thresholds"},
                                          "thresholds": {"mode": "absolute", "steps": [{"color": "green", "value": None}, {"color": "orange", "value": 1}]}}}})

# ---- Ligne 3 : état des pods ----
row("Pods (namespace shop)", 23)
panel("bargauge", "Réplicas disponibles par déploiement",
      [(f"kube_deployment_status_replicas_available{{{NS}}}", "{{deployment}}")], 0, 24, 8, 8,
      extra={"options": {"orientation": "horizontal", "displayMode": "gradient",
                         "reduceOptions": {"calcs": ["lastNotNull"]}},
             "fieldConfig": {"defaults": {"unit": "short", "min": 0, "max": 2}}})
panel("timeseries", "CPU par pod", [(f'sum by (pod) (rate(container_cpu_usage_seconds_total{{{NS},container!=""}}[2m]))', "{{pod}}")],
      8, 24, 8, 8, unit="cores")
panel("timeseries", "Mémoire par pod", [(f'sum by (pod) (container_memory_working_set_bytes{{{NS},container!=""}})', "{{pod}}")],
      16, 24, 8, 8, unit="bytes")
panel("timeseries", "Redémarrages de conteneurs (cumul)", [(f"sum by (pod) (kube_pod_container_status_restarts_total{{{NS}}})", "{{pod}}")],
      0, 32, 24, 6, desc="Un pod qui redémarre en boucle apparaît ici (liveness probe, plantage...)")

# ---- Ligne 4 : HTTP ----
row("Trafic HTTP des microservices", 38)
panel("timeseries", "Requêtes par seconde", [(f"sum by (service) (rate(http_requests_total{{{NS}}}[2m]))", "{{service}}")],
      0, 39, 8, 8, unit="reqps")
panel("timeseries", "Latence p95", [(f"histogram_quantile(0.95, sum by (le, service) (rate(http_request_duration_seconds_bucket{{{NS}}}[5m])))", "{{service}}")],
      8, 39, 8, 8, unit="s")
panel("timeseries", "Erreurs (4xx / 5xx) par seconde",
      [(f'sum by (service, status) (rate(http_requests_total{{{NS},status=~"[45].."}}[2m]))', "{{service}} {{status}}")],
      16, 39, 8, 8, unit="reqps")

dashboard = {
    "uid": "shopcrm-overview", "title": "ShopCRM : vue d'ensemble", "tags": ["shopcrm"],
    "timezone": "browser", "schemaVersion": 39, "version": 1, "editable": True,
    "refresh": "10s", "time": {"from": "now-30m", "to": "now"}, "panels": panels,
}
here = pathlib.Path(__file__).parent
(here / "dashboard-shopcrm.json").write_text(json.dumps(dashboard, indent=2, ensure_ascii=False) + "\n")

# ConfigMap : le label grafana_dashboard=1 déclenche l'import par le sidecar Grafana
body = json.dumps(dashboard, ensure_ascii=False, indent=2)
cm = ("# Généré par build-dashboard.py : ne pas modifier à la main\n"
      "apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: grafana-dashboard-shopcrm\n  namespace: monitoring\n"
      "  labels:\n    grafana_dashboard: \"1\"\ndata:\n  shopcrm-overview.json: |\n"
      + "\n".join("    " + line for line in body.splitlines()) + "\n")
(here / "dashboard-configmap.yaml").write_text(cm)
print(f"{len([p for p in panels if p['type'] != 'row'])} panneaux générés")
