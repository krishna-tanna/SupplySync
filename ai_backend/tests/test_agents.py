"""Unit tests for all 4 SupplySync AI Python agents (no Firebase network required)."""

from __future__ import annotations

import os
import sys
import unittest
from datetime import datetime, timedelta, timezone

# Ensure `app` package is importable when run from `ai_backend/` or repo root
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from app.agents.demand_forecasting import run_demand_forecasting
from app.agents.disruption_risk import run_disruption_risk
from app.agents.procurement_execution import run_procurement_execution
from app.agents.route_allocation import run_route_allocation


class TestSupplySyncAgents(unittest.TestCase):
    def test_demand_forecasting_with_history_and_low_stock(self):
        now = datetime.now(timezone.utc)
        orders = [
            {
                "orderId": f"ord-{i}",
                "productId": "prod-cotton",
                "productNameSnapshot": "Raw Cotton",
                "quantity": 100 + i * 10,
                "unit": "kg",
                "orderStatus": "completed",
                "confirmedAt": (now - timedelta(days=30 - i * 5)).isoformat(),
            }
            for i in range(6)
        ]
        inventory = [
            {
                "inventoryId": "inv-1",
                "productId": "prod-cotton",
                "productName": "Raw Cotton",
                "sku": "COT-1",
                "availableQuantity": 200,
                "reorderLevel": 400,
                "unit": "kg",
            },
            {
                "inventoryId": "inv-2",
                "productId": "prod-dye",
                "productName": "Reactive Dye",
                "sku": "DYE-1",
                "availableQuantity": 50,
                "reorderLevel": 100,
                "unit": "litres",
            },
        ]
        recs, _ = run_demand_forecasting("biz-buyer", orders, inventory, horizon_days=30)
        self.assertEqual(len(recs), 2)
        self.assertTrue(all(r.agentName == "demand_forecasting" for r in recs))
        dye_rec = next(r for r in recs if "prod-dye" in r.relatedRecordIds)
        self.assertEqual(dye_rec.supportingData["methodUsed"], "reorder_threshold_rule")

    def test_disruption_risk_detects_delay_dispute_and_supplier_history(self):
        past = (datetime.now(timezone.utc) - timedelta(days=2)).isoformat()
        shipments = [
            {
                "shipmentId": "shp-1",
                "shipmentCode": "SHP-001",
                "orderId": "ord-1",
                "currentStatus": "delayed",
                "estimatedDeliveryTime": past,
                "assignedTransporterName": "DeshLine",
            }
        ]
        events = [{"shipmentId": "shp-1", "eventStatus": "delayed"}]
        disputes = [
            {
                "disputeId": "dsp-1",
                "shipmentId": "shp-1",
                "orderId": "ord-1",
                "disputeType": "quantity_mismatch",
                "disputeStatus": "open",
                "expectedQuantity": 100,
                "actualQuantity": 96,
                "description": "4 kg short",
            }
        ]
        orders = [
            {"orderId": "o1", "supplierBusinessId": "sup-x", "orderStatus": "rejected"},
            {"orderId": "o2", "supplierBusinessId": "sup-x", "orderStatus": "cancelled"},
            {"orderId": "o3", "supplierBusinessId": "sup-x", "orderStatus": "completed"},
        ]
        recs, _ = run_disruption_risk("biz-buyer", shipments, events, disputes, orders)
        self.assertGreaterEqual(len(recs), 4)
        self.assertTrue(any("sup-x" in r.relatedRecordIds for r in recs))

    def test_route_allocation_returns_honest_static_plan(self):
        warehouses = [
            {
                "warehouseId": "wh-1",
                "warehouseName": "Surat Depot",
                "address": {"city": "Surat", "state": "Gujarat"},
                "availableCapacityTonnes": 300,
            },
            {
                "warehouseId": "wh-2",
                "warehouseName": "Pune Hub",
                "address": {"city": "Pune", "state": "Maharashtra"},
                "availableCapacityTonnes": 200,
            },
        ]
        inventory = [
            {
                "productId": "prod-1",
                "productName": "Boxes",
                "warehouseId": "wh-1",
                "warehouseName": "Surat Depot",
                "availableQuantity": 500,
                "unit": "boxes",
                "unitCost": 40,
            },
            {
                "productId": "prod-1",
                "productName": "Boxes",
                "warehouseId": "wh-2",
                "warehouseName": "Pune Hub",
                "availableQuantity": 200,
                "unit": "boxes",
                "unitCost": 38,
            },
        ]
        recs, limitations = run_route_allocation(
            "biz-1", warehouses, inventory, target_product_id="prod-1", target_quantity=300, destination_city="Pune"
        )
        self.assertEqual(len(recs), 1)
        self.assertTrue(any("no live traffic" in l.lower() for l in limitations))

    def test_procurement_execution_ranks_without_auto_ordering(self):
        products = [
            {
                "productId": "p-own",
                "businessId": "biz-buyer",
                "productName": "Own Cotton",
                "category": "Raw Cotton",
                "listingStatus": "active",
                "availableQuantity": 1000,
                "MOQ": 50,
                "price": 10,
                "dispatchTime": 1,
                "unit": "kg",
            },
            {
                "productId": "p-sup-a",
                "businessId": "biz-sup-a",
                "businessName": "Supplier A",
                "productName": "Cotton A",
                "category": "Raw Cotton",
                "listingStatus": "active",
                "availableQuantity": 1000,
                "MOQ": 50,
                "price": 20,
                "dispatchTime": 2,
                "unit": "kg",
            },
            {
                "productId": "p-sup-b",
                "businessId": "biz-sup-b",
                "businessName": "Supplier B",
                "productName": "Cotton B",
                "category": "Raw Cotton",
                "listingStatus": "active",
                "availableQuantity": 1000,
                "MOQ": 50,
                "price": 16,
                "dispatchTime": 3,
                "unit": "kg",
            },
        ]
        recs, _ = run_procurement_execution("biz-buyer", products, [], target_quantity=100)
        self.assertEqual(len(recs), 1)
        # Must exclude caller's own business listing!
        self.assertNotIn("p-own", recs[0].relatedRecordIds)
        self.assertIn("approval required", recs[0].recommendation.lower())


if __name__ == "__main__":
    unittest.main()
