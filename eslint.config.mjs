import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // A warning, not an error: code from before CR-001 breaks this rule in 38
      // places. Do not add new cases.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
];

export default config;
