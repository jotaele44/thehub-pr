"""Fail-closed checks for the non-binding PR-IOM obsolescence registry ownership proposal (ADR 0019)."""
import json
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]
PROPOSAL = ROOT / "docs/governance/infrastructure_obsolescence_ownership_proposal.v1.json"
ADR = ROOT / "docs/adr/0019-infrastructure-obsolescence-registry-ownership-proposal.md"

PROTECTED = {
    "canonical_promotion", "cross_producer_identity_merge", "merge", "deploy", "release",
    "source_ownership_transfer",
}
GATES = {
    "HUB_ARCHITECTURE_DISPOSITION", "AUTHORITATIVE_SOURCE_AND_IDENTITY_PROVENANCE",
    "CRS_TEMPORAL_BYTE_RECEIPTS", "REPOSITORY_SPECIFIC_REVIEWS",
    "EXACT_HEAD_CI_SECURITY_GUI", "QUALIFIED_MERGED_HEAD_REPLAY",
    "SIX_CONSUMER_PIN_RECONCILIATION", "THEHUB_LOCKSTEP", "LICENSED_ENGINEER_REVIEW",
}


def validate(candidate):
    expected = {
        "schema": "thehub-obsolescence-ownership-decision-proposal/1",
        "status": "PROPOSED",
        "accepted": False,
        "investigation": "PR-IOM",
        "vector": "PR-IOM-001",
        "policy_authority": "jotaele44/thehub-pr",
        "candidate_registry_producer": "jotaele44/aguayluz-pr",
        "certification": "WITHHELD",
    }
    for key, value in expected.items():
        if type(candidate.get(key)) is not type(value) or candidate[key] != value:
            raise ValueError("unapproved or contradictory proposal: " + key)
    reference = candidate["proposal_reference"]
    if reference.get("repository") != "jotaele44/aguayluz-pr" or reference.get("pull_requests") != [
        {"pull_request": 441, "merge_sha": "4f98753743505a12ffdbe052a89563e14f178337"},
        {"pull_request": 469, "merge_sha": "da4c0c3d4eb29f0b24e759455c5991d45c9ad3d9"},
    ]:
        raise ValueError("source work identity mismatch")
    if candidate["authority_dependencies"] != {
        "thehub_identity_adr_0009": "PROPOSED",
        "moneysweep_domain_adr_0018": "PROPOSED",
        "spiderweb_component_types": "NOT_DEFINED",
        "component_obsolescence_status": "ALL_O0_UNVERIFIED",
    }:
        raise ValueError("authority or evidence contradiction")
    responsibilities = candidate["candidate_responsibilities"]
    if responsibilities != {
        "component_obsolescence_registry": "jotaele44/aguayluz-pr",
        "spatial_binding": "jotaele44/spiderweb-pr",
        "procurement_and_funding": "jotaele44/moneysweep-pr",
        "docket_monitoring": "jotaele44/centinelas-pr",
        "cross_producer_coordination": "jotaele44/thehub-pr",
    }:
        raise ValueError("duplicate, missing or reassigned authority domain")
    if "jotaele44/mucaro-ai" in responsibilities.values():
        raise ValueError("adjacent repository given record ownership")
    actions = candidate["authorization"]
    if set(actions) != PROTECTED:
        raise ValueError("unknown protected authorization")
    if any(value is not False for value in actions.values()):
        raise ValueError("protected operation authorized")
    if set(candidate["required_gates"]) != GATES:
        raise ValueError("mandatory gate missing")
    return True


class ObsolescenceOwnershipProposalTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.valid = json.loads(PROPOSAL.read_text(encoding="utf-8"))

    def test_valid_proposal(self):
        self.assertTrue(validate(self.valid))

    def test_adr_states_it_is_not_accepted(self):
        text = ADR.read_text(encoding="utf-8")
        self.assertIn("Proposed — **NOT ACCEPTED**", text)
        self.assertIn("WITHHELD", text)

    def check_rejection(self, path, value):
        test = json.loads(json.dumps(self.valid))
        obj = test
        for key in path[:-1]:
            obj = obj[key]
        obj[path[-1]] = value
        with self.assertRaises(ValueError):
            validate(test)

    def test_cannot_accept_without_governance(self):
        self.check_rejection(["accepted"], True)

    def test_cannot_change_certification(self):
        self.check_rejection(["certification"], "PASS")

    def test_cannot_authorize_any_protected_operation(self):
        for action in PROTECTED:
            with self.subTest(action=action):
                self.check_rejection(["authorization", action], True)

    def test_cannot_fake_ratification_of_dependencies(self):
        self.check_rejection(["authority_dependencies", "thehub_identity_adr_0009"], "ACCEPTED")
        self.check_rejection(["authority_dependencies", "moneysweep_domain_adr_0018"], "ACCEPTED")

    def test_cannot_claim_verified_obsolescence(self):
        self.check_rejection(["authority_dependencies", "component_obsolescence_status"], "VERIFIED")

    def test_cannot_give_adjacent_repo_ownership(self):
        self.check_rejection(["candidate_responsibilities", "docket_monitoring"], "jotaele44/mucaro-ai")

    def test_cannot_drop_engineer_review(self):
        self.check_rejection(["required_gates"], sorted(GATES - {"LICENSED_ENGINEER_REVIEW"}))

    def test_cannot_substitute_source_sha(self):
        self.check_rejection(["proposal_reference", "pull_requests"],
                             [{"pull_request": 441, "merge_sha": "a" * 40}])


if __name__ == "__main__":
    unittest.main()
