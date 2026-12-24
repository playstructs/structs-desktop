// Golden vectors for the mirror's proof rules, computed by the chain's OWN
// code. mirror_golden.sh lifts the functions out of structsd's timed_work.go
// and production_work.go into chain.go next to this file, so every number
// below comes from them exactly as validators execute them.
//
// The first legal height is also found by LINEAR scan over TimedTarget, so the
// Rust side's inverse is checked against the definition and not only against
// the chain's own search.
package main

import (
	"encoding/hex"
	"encoding/json"
	"os"
	"strconv"
)

// A completion as the chain judges it: CheckWorkProof(challenge, work, proof, nonce).
type proofCase struct {
	Challenge string `json:"challenge"`
	Work      uint64 `json:"work"`
	Proof     string `json:"proof"`
	Nonce     string `json:"nonce"`
	Valid     bool   `json:"valid"`
}

type golden struct {
	Source    string `json:"source"`
	SourceSHA string `json:"source_sha256"`
	// [age, range, bits, work] from TimedTarget.
	Target [][4]uint64 `json:"target"`
	// [range, first legal age] from FirstLegalHeight; 0 = never.
	Opens [][2]uint64 `json:"opens"`
	// [displayed shield, range] from RaidRange.
	Raid   [][2]uint64 `json:"raid"`
	Proofs []proofCase `json:"proofs"`
	Production uint64  `json:"production_work"`
	// Attribute enum names by index, as the chain numbers the store keys.
	Enums map[string][]string `json:"enums"`
}

func main() {
	const start = 1_000_000
	ranges := []uint64{0, 1, 2, 3, 5, 10, 25, 50, 64, 100, 160, 165, 175, 225, 325, 700, 1440, 3600, 5000}

	var target [][4]uint64
	add := func(age, r uint64) {
		bits, work := TimedTarget(start, start+age, r)
		target = append(target, [4]uint64{age, r, uint64(bits), work})
	}
	var opens [][2]uint64
	for _, r := range ranges {
		for age := uint64(0); age <= 300; age++ {
			add(age, r)
		}
		for d := int64(-3); d <= 3; d++ {
			if a := int64(r) + d; a > 300 {
				add(uint64(a), r)
			}
		}
		// Deterministic spread out to twice the range (an LCG, no seeds to drift).
		x := uint64(0x9E3779B97F4A7C15) ^ r
		for i := 0; i < 100; i++ {
			x = x*6364136223846793005 + 1442695040888963407
			add(x%(r*2+1000), r)
		}
		first := FirstLegalHeight(start, r)
		scan := uint64(0)
		for age := uint64(0); age <= r && scan == 0; age++ {
			if _, work := TimedTarget(start, start+age, r); work != 0 {
				scan = age
			}
		}
		if first != 0 && first-start != scan {
			panic("FirstLegalHeight disagrees with TimedTarget at range " + strconv.FormatUint(r, 10))
		}
		opens = append(opens, [2]uint64{r, scan})
	}
	// Extremes the big-number path has to survive.
	add(1<<62, 3600)
	add(1<<40, 1<<50)

	var raid [][2]uint64
	for shield := uint64(0); shield <= 700; shield++ {
		raid = append(raid, [2]uint64{shield, RaidRange(shield)})
	}
	raid = append(raid, [2]uint64{^uint64(0), RaidRange(^uint64(0))})

	var proofs []proofCase
	judge := func(c []byte, work uint64, proof, nonce string) {
		proofs = append(proofs, proofCase{hex.EncodeToString(c), work, proof, nonce, CheckWorkProof(c, work, proof, nonce)})
	}
	for i := byte(0); i < 4; i++ {
		c := make([]byte, 32)
		for j := range c {
			c[j] = i*31 + byte(j)
		}
		var input [40]byte
		copy(input[:], c)
		for _, n := range []uint64{0, 1, 24258, 1 << 32, 1<<53 + 1, ^uint64(0)} {
			d := WorkDigest(&input, n)
			proof, nonce := hex.EncodeToString(d[:]), strconv.FormatUint(n, 10)
			for _, work := range []uint64{0, 1, 2, 16, 1 << 10, 1 << 31, ProductionWork} {
				judge(c, work, proof, nonce)
			}
			judge(c, 1, proof, "0"+nonce)
			judge(c, 1, proof[:63], nonce)
		}
	}

	enums := map[string][]string{}
	if b, err := os.ReadFile("enums.json"); err == nil {
		_ = json.Unmarshal(b, &enums)
	}
	out := golden{Source: os.Getenv("GOLDEN_SOURCE"), SourceSHA: os.Getenv("GOLDEN_SHA"), Target: target, Opens: opens, Raid: raid, Proofs: proofs, Production: ProductionWork, Enums: enums}
	if err := json.NewEncoder(os.Stdout).Encode(out); err != nil {
		panic(err)
	}
}
