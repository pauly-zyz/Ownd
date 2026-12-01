// Compile contracts/MockMontra.sol with solc-js (no network download). Output: contracts/out/MockMontra.json
const fs = require("fs"); const path = require("path"); const solc = require("solc");
const src = fs.readFileSync(path.join(__dirname, "../contracts/MockMontra.sol"), "utf8");
const out = JSON.parse(solc.compile(JSON.stringify({ language: "Solidity", sources: { "MockMontra.sol": { content: src } },
  settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } } })));
const errs = (out.errors || []).filter((e) => e.severity === "error");
if (errs.length) { console.error(errs.map((e) => e.formattedMessage).join("\n")); process.exit(1); }
const c = out.contracts["MockMontra.sol"].MockMontra;
fs.mkdirSync(path.join(__dirname, "../contracts/out"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "../contracts/out/MockMontra.json"), JSON.stringify({ abi: c.abi, bytecode: "0x" + c.evm.bytecode.object }, null, 1));
console.log("compiled MockMontra, bytecode bytes:", c.evm.bytecode.object.length / 2);
