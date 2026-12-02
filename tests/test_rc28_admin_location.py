"""RC28 Hub isolated admin-only location contract regression tests.

No geometry is inferred from municipality. This development schema cannot be
released until the frozen schema manifest and producer integrations are validated.
"""
import json
import unittest
from pathlib import Path
from jsonschema import Draft7Validator
ROOT=Path(__file__).resolve().parents[1]
SCHEMA=json.loads((ROOT/"schemas/federation_observation.schema.json").read_text())
class AdminLocation(unittest.TestCase):
 def setUp(self):
  self.v=Draft7Validator(SCHEMA["properties"]["location"])
 def assertValid(self,x):
  self.assertEqual(list(self.v.iter_errors(x)),[])
 def assertInvalid(self,x):
  self.assertTrue(list(self.v.iter_errors(x)))
 def test_admin_municipality_only(self):
  self.assertValid({"municipality":"San Juan"})
 def test_wgs84_point(self):
  self.assertValid({"lat":18.4655,"lon":-66.1057})
 def test_wgs84_point_with_raw_municipality(self):
  self.assertValid({"lat":18.4655,"lon":-66.1057,"municipality":"San Juan"})
 def test_half_point_rejected(self):
  self.assertInvalid({"lat":18.4655})
  self.assertInvalid({"lon":-66.1057})
 def test_half_point_with_municipality_rejected(self):
  self.assertInvalid({"municipality":"San Juan","lat":18.4655})
  self.assertInvalid({"municipality":"San Juan","lon":-66.1057})
 def test_bad_point_ranges(self):
  self.assertInvalid({"lat":91,"lon":-66})
  self.assertInvalid({"lat":18,"lon":181})
 def test_bad_municipality(self):
  self.assertInvalid({"municipality":""})
  self.assertInvalid({"municipality":None})
 def test_empty_or_unlocated_altitude_rejected(self):
  self.assertInvalid({})
  self.assertInvalid({"altitude_ft":20})
 def test_raw_municipality_no_fabricated_coordinate(self):
  original={"municipality":"San Juan"}
  self.assertValid(original)
  self.assertNotIn("lat",original)
  self.assertNotIn("lon",original)
if __name__=="__main__":unittest.main()
