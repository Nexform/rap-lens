import js from "@eslint/js";
import tseslint from "typescript-eslint";

// ARCHITECTURE.md section 7: core and server never touch an IDE, the disk or the network.
const noHostAccess = {
  "no-restricted-imports": [
    "error",
    {
      patterns: [
        {
          group: [
            "vscode",
            "vscode-languageclient*",
            "fs",
            "fs/*",
            "net",
            "http",
            "https",
            "dns",
            "child_process",
            "node:*",
          ],
          message: "This package must stay free of IDE, disk and network access.",
        },
      ],
    },
  ],
};

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "clients/eclipse/**"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  { files: ["packages/core/src/**", "packages/server/src/**"], rules: noHostAccess },
  {
    files: ["scripts/**"],
    languageOptions: {
      globals: {
        process: "readonly",
        console: "readonly",
        Buffer: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
      },
    },
  },
);
