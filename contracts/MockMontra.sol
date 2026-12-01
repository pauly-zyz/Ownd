// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/**
 * TESTNET-ONLY mock of Montra's factory + hook, for exercising Ownd's UI/wallet flow on Elysium
 * testnet (Montra itself is not deployed there). It mirrors exactly the interface Ownd uses:
 *   - launch:  selector 0x579ba2d5(LaunchParams)   -> emits the same event (topic0 0x4961817c…)
 *   - claim:   selector 0x96c144f0(bytes32,address) -> recipient-only, reverts 0x586d3357 otherwise
 *   - Claimed: topic0 0x8e516b1b… (poolId, recipient) amount
 * It has NO Uniswap v4 pool: trading is not available against the mock. Fees are simulated with
 * accrue(poolId) (anyone can send HYPE to a pool's fee balance).
 */
contract MockToken {
    string public name;
    string public symbol;
    uint8 public constant decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(string memory n, string memory s, uint256 supply, address to) {
        name = n; symbol = s; totalSupply = supply; balanceOf[to] = supply;
        emit Transfer(address(0), to, supply);
    }
    function approve(address sp, uint256 v) external returns (bool) { allowance[msg.sender][sp] = v; emit Approval(msg.sender, sp, v); return true; }
    function transfer(address to, uint256 v) external returns (bool) { _t(msg.sender, to, v); return true; }
    function transferFrom(address f, address to, uint256 v) external returns (bool) {
        uint256 a = allowance[f][msg.sender];
        if (a != type(uint256).max) { require(a >= v, "allowance"); allowance[f][msg.sender] = a - v; }
        _t(f, to, v); return true;
    }
    function _t(address f, address to, uint256 v) internal { require(balanceOf[f] >= v, "balance"); balanceOf[f] -= v; balanceOf[to] += v; emit Transfer(f, to, v); }
}

contract MockMontra {
    struct Meta { string image; string description; string[5] socials; }
    struct LaunchParams {
        string name; string symbol; bytes metadataURI; Meta meta;
        uint256 configId; uint256 totalSupply; bytes32 salt;
        address[] recipients; uint256[] bps;
        uint256 initialBuyHype; uint256 minTokensOut;
        uint256 r0; uint256 r1; uint256 r2; uint256 r3;
    }

    bytes4 constant LAUNCH = 0x579ba2d5;
    bytes4 constant CLAIM = 0x96c144f0;
    bytes32 constant LAUNCH_TOPIC = 0x4961817ce3ab7655aeb0a1693c07f08a5b793c56901461b33bb3753758244c6f;
    bytes32 constant CLAIMED_TOPIC = 0x8e516b1bd244658d81db3afcb0a968075b1d535a0e97d62254d5fb333e0e3ec7;
    bytes4 constant ERR_NOT_RECIPIENT = 0x586d3357;

    mapping(bytes32 => address) public recipientOf;
    mapping(bytes32 => uint256) public accrued;

    function accrue(bytes32 poolId) external payable {
        require(recipientOf[poolId] != address(0), "unknown pool");
        accrued[poolId] += msg.value;
    }

    fallback(bytes calldata data) external payable returns (bytes memory) {
        bytes4 sel = bytes4(data[:4]);
        if (sel == LAUNCH) return abi.encode(_launch(abi.decode(data[4:], (LaunchParams))));
        if (sel == CLAIM) {
            (bytes32 poolId, address to) = abi.decode(data[4:], (bytes32, address));
            return abi.encode(_claim(poolId, to));
        }
        revert("unknown selector");
    }

    function _launch(LaunchParams memory p) internal returns (address token) {
        require(p.configId <= 4, "config");
        require(msg.value == p.initialBuyHype, "value");
        require(p.recipients.length == p.bps.length && p.recipients.length <= 4, "recipients");
        uint256 sum;
        for (uint256 i; i < p.bps.length; i++) sum += p.bps[i];
        require(p.recipients.length == 0 || sum == 10_000, "bps");
        address recipient = p.recipients.length == 0 ? msg.sender : p.recipients[0];

        token = address(new MockToken{salt: p.salt}(p.name, p.symbol, p.totalSupply, address(this)));
        bytes32 poolId = keccak256(abi.encode(address(0), token, uint24(0x800000), int24(200), address(this)));
        recipientOf[poolId] = recipient;
        if (msg.value > 0) accrued[poolId] += msg.value / 100; // pretend 1% fee on the initial buy

        bytes memory d = abi.encode(p.configId, address(0), uint256(1), p.totalSupply, uint256(169800), recipient, uint256(0), p.initialBuyHype, uint256(0));
        bytes32 t0 = LAUNCH_TOPIC;
        bytes32 t1 = bytes32(uint256(uint160(token)));
        bytes32 t2 = bytes32(uint256(uint160(msg.sender)));
        assembly { log4(add(d, 32), mload(d), t0, t1, t2, poolId) }
    }

    function _claim(bytes32 poolId, address to) internal returns (uint256 amount) {
        if (msg.sender != recipientOf[poolId]) {
            bytes4 e = ERR_NOT_RECIPIENT;
            assembly { mstore(0, e) revert(0, 4) }
        }
        amount = accrued[poolId];
        accrued[poolId] = 0;
        if (amount > 0) {
            (bool ok, ) = to.call{value: amount}("");
            require(ok, "transfer");
        }
        bytes memory d = abi.encode(amount);
        bytes32 t0 = CLAIMED_TOPIC;
        bytes32 t2 = bytes32(uint256(uint160(msg.sender)));
        assembly { log3(add(d, 32), mload(d), t0, poolId, t2) }
    }

    receive() external payable { revert("use accrue"); }
}
