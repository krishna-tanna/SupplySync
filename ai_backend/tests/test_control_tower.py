"""End-to-end tests for the 5-Agent LangGraph Cyclic Control Tower,
OR-Tools MILP Pareto Solver, Inter-Agent Negotiation, Critic Self-Healing,
and Cascading Disruption Benchmarks (no network required)."""

from __future__ import annotations

import os
import sys
import unittest
from datetime import datetime, timedelta, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from app.graph.workflow import run_autonomous_control_tower
from app.tools.network_graph import get_scenario_presets


def _sample_supply_chain_data():
    now = datetime.now(timezone.utc)
    businesses = [
        {
            "businessId": "biz-kaveri",
            "businessName": "Kaveri Textiles & Apparel Pvt. Ltd.",
            "businessType": "Manufacturer",
            "address": {"city": "Surat", "state": "Gujarat"},
            "contactDetails": {"phone": "+91 98250 12345", "email": "ops@kaveri.in", "contactPerson": "Aarav"},
        },
        {
            "businessId": "biz-saurashtra",
            "businessName": "Saurashtra Cotton Agro Mills",
            "businessType": "Supplier",
            "address": {"city": "Rajkot", "state": "Gujarat"},
            "contactDetails": {"phone": "+91 98790 45678", "email": "sales@saurashtra.in", "contactPerson": "Priya"},
        },
        {
            "businessId": "biz-vidarbha",
            "businessName": "Vidarbha Natural Fibres LLP",
            "businessType": "Supplier",
            "address": {"city": "Nagpur", "state": "Maharashtra"},
            "contactDetails": {"phone": "+91 98220 33411", "email": "orders@vidarbha.in", "contactPerson": "Rajesh"},
        },
        {
            "businessId": "biz-deccan-cotton",
            "businessName": "Deccan Agro & Cotton Traders",
            "businessType": "Wholesaler",
            "address": {"city": "Warangal", "state": "Telangana"},
            "contactDetails": {"phone": "+91 94401 77889", "email": "trade@deccan.in", "contactPerson": "Srinivas"},
        },
    ]
    warehouses = [
        {
            "warehouseId": "wh-surat-1",
            "businessId": "biz-kaveri",
            "warehouseName": "Kaveri Surat Central Depot",
            "address": {"city": "Surat", "state": "Gujarat"},
            "capacity": 650,
            "usedCapacityTonnes": 420,
        },
        {
            "warehouseId": "wh-pune-2",
            "businessId": "biz-kaveri",
            "warehouseName": "Kaveri West Distribution Hub",
            "address": {"city": "Pune", "state": "Maharashtra"},
            "capacity": 500,
            "usedCapacityTonnes": 210,
        },
    ]
    products = [
        {
            "productId": "lst-cotton-1",
            "businessId": "biz-saurashtra",
            "businessName": "Saurashtra Cotton Agro Mills",
            "productName": "Shankar-6 Organic Raw Cotton",
            "category": "Raw Cotton & Textiles",
            "listingStatus": "active",
            "availableQuantity": 4500,
            "MOQ": 50,
            "price": 170,
            "dispatchTime": 2,
            "unit": "kg",
            "locationCity": "Rajkot",
        },
        {
            "productId": "lst-cotton-2",
            "businessId": "biz-vidarbha",
            "businessName": "Vidarbha Natural Fibres LLP",
            "productName": "Long-Staple Raw Cotton Lint",
            "category": "Raw Cotton & Textiles",
            "listingStatus": "active",
            "availableQuantity": 1800,
            "MOQ": 100,
            "price": 180,
            "dispatchTime": 3,
            "unit": "kg",
            "locationCity": "Nagpur",
        },
        {
            "productId": "lst-cotton-3",
            "businessId": "biz-deccan-cotton",
            "businessName": "Deccan Agro & Cotton Traders",
            "productName": "Combed Cotton Sliver (Bulk)",
            "category": "Raw Cotton & Textiles",
            "listingStatus": "active",
            "availableQuantity": 1350,
            "MOQ": 75,
            "price": 195,
            "dispatchTime": 2,
            "unit": "kg",
            "locationCity": "Warangal",
        },
    ]
    inventory = [
        {
            "inventoryId": "inv-surat-cotton",
            "businessId": "biz-kaveri",
            "warehouseId": "wh-surat-1",
            "warehouseName": "Kaveri Surat Central Depot",
            "productId": "lst-cotton-1",
            "productName": "Shankar-6 Organic Raw Cotton",
            "sku": "COT-SH6-001",
            "availableQuantity": 280,
            "reorderLevel": 600,
            "safetyStock": 200,
            "unit": "kg",
            "unitCost": 165,
        },
        {
            "inventoryId": "inv-pune-cotton",
            "businessId": "biz-kaveri",
            "warehouseId": "wh-pune-2",
            "warehouseName": "Kaveri West Distribution Hub",
            "productId": "lst-cotton-1",
            "productName": "Shankar-6 Organic Raw Cotton",
            "sku": "COT-SH6-001",
            "availableQuantity": 650,
            "reorderLevel": 300,
            "safetyStock": 150,
            "unit": "kg",
            "unitCost": 160,
        },
    ]
    orders = [
        {
            "orderId": f"ord-{i}",
            "productId": "lst-cotton-1",
            "productNameSnapshot": "Shankar-6 Organic Raw Cotton",
            "quantity": 180 + i * 20,
            "unit": "kg",
            "orderStatus": "completed",
            "confirmedAt": (now - timedelta(days=25 - i * 4)).isoformat(),
        }
        for i in range(5)
    ]
    shipments = [
        {
            "shipmentId": "shp-412",
            "shipmentCode": "SHP-2026-0412",
            "orderId": "ord-1",
            "productName": "Shankar-6 Organic Raw Cotton",
            "currentStatus": "delayed",
            "pickupLocation": {"city": "Rajkot", "state": "Gujarat", "label": "Rajkot"},
            "destinationLocation": {"city": "Surat", "state": "Gujarat", "label": "Surat"},
            "sourceName": "Saurashtra Cotton Agro Mills",
            "destinationName": "Kaveri Surat Central Depot",
        }
    ]
    return businesses, warehouses, products, inventory, orders, shipments


class TestPS05ControlTower(unittest.TestCase):
    def test_cascading_nh48_surge_produces_3_pareto_plans_and_improves_kpis(self):
        businesses, warehouses, products, inventory, orders, shipments = _sample_supply_chain_data()
        run = run_autonomous_control_tower(
            business_id="biz-kaveri",
            actor_user_id="usr-test",
            businesses=businesses,
            warehouses=warehouses,
            products=products,
            inventory=inventory,
            orders=orders,
            shipments=shipments,
            disputes=[],
            scenario_id="cascade_nh48_surge",
            budget_cap_inr=120000.0,
            target_sla_percent=94.0,
            execution_mode="human_in_the_loop",
            persist=False,
        )

        self.assertEqual(len(run.paretoPlans), 3)
        self.assertGreaterEqual(len(run.executionLogs), 5)
        self.assertGreaterEqual(len(run.negotiationTranscript), 2)
        self.assertTrue(run.criticReport.passed)

        selected = next(p for p in run.paretoPlans if p.planId == run.selectedPlanId)
        # Must strictly avoid the blocked Rajkot -> Surat corridor!
        for po in selected.reorderDirectives:
            self.assertNotEqual(po.supplierBusinessId, "biz-saurashtra")
        # Must improve fill rate and recover delivery delay vs do-nothing baseline
        self.assertGreater(selected.kpis.fillRatePercent, run.baselineKpis.fillRatePercent)
        self.assertGreater(selected.deltaVsBaseline.delayRecoveredDays, 0)

    def test_all_4_preset_cascading_scenarios_pass_critic_guardrails(self):
        businesses, warehouses, products, inventory, orders, shipments = _sample_supply_chain_data()
        for preset in get_scenario_presets():
            run = run_autonomous_control_tower(
                business_id="biz-kaveri",
                actor_user_id="usr-test",
                businesses=businesses,
                warehouses=warehouses,
                products=products,
                inventory=inventory,
                orders=orders,
                shipments=shipments,
                disputes=[],
                scenario_id=preset.scenarioId,
                budget_cap_inr=preset.defaultBudgetCapInr,
                target_sla_percent=preset.defaultTargetSlaPercent,
                execution_mode="human_in_the_loop",
                persist=False,
            )
            self.assertEqual(len(run.paretoPlans), 3, msg=f"Failed 3 plans on {preset.scenarioId}")
            self.assertTrue(run.criticReport.passed, msg=f"Critic failed on {preset.scenarioId}: {run.criticReport}")

    def test_tight_budget_triggers_critic_recovery_and_negotiation(self):
        businesses, warehouses, products, inventory, orders, shipments = _sample_supply_chain_data()
        run = run_autonomous_control_tower(
            business_id="biz-kaveri",
            actor_user_id="usr-test",
            businesses=businesses,
            warehouses=warehouses,
            products=products,
            inventory=inventory,
            orders=orders,
            shipments=shipments,
            disputes=[],
            scenario_id="dual_cascade_stress",
            budget_cap_inr=20000.0,  # Intentionally ultra-tight to verify recovery!
            target_sla_percent=95.0,
            execution_mode="human_in_the_loop",
            persist=False,
        )
        # Should have triggered negotiation and/or critic recovery retry
        has_negotiation_or_recovery = (
            any(m.stance == "counter_proposal" for m in run.negotiationTranscript)
            or run.criticReport.retriesUsed > 0
        )
        self.assertTrue(has_negotiation_or_recovery)
        self.assertTrue(run.criticReport.passed)

    def test_groq_primary_llm_selection(self):
        from dataclasses import replace
        from unittest.mock import patch
        from app.core import llm as llm_module
        from app.core.config import settings as current_settings

        groq_and_gemini = replace(
            current_settings,
            llm_provider="groq",
            groq_api_key="test-groq-key",
            groq_model="openai/gpt-oss-120b",
            gemini_api_key="test-gemini-key",
        )
        with patch.object(llm_module, "settings", groq_and_gemini):
            self.assertEqual(llm_module.get_llm_mode(), "groq-gpt-oss-120b")

        no_keys = replace(
            current_settings,
            llm_provider="groq",
            groq_api_key=None,
            gemini_api_key=None,
        )
        with patch.object(llm_module, "settings", no_keys):
            self.assertEqual(llm_module.get_llm_mode(), "deterministic-symbolic")


if __name__ == "__main__":
    unittest.main()
