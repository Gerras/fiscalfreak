import { execFileSync } from "node:child_process";

const python = process.platform === "win32" ? "../.venv/Scripts/python.exe" : "../.venv/bin/python";
execFileSync(python, ["-B", "../backend/export_schema.py"], { stdio: "inherit" });
