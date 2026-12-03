"""Reference values for the sample-size engine (site/app/sample.js), generated with statsmodels.

Run:  python3 tests/golden/make_sample_reference.py   (needs statsmodels; writes tests/golden/sample-reference.json)

For each case the sample size is the smallest whole n1 whose statsmodels power meets the target, using the same
integer convention as the JavaScript engine: n2 = ceil(ratio * n1), and the ratio passed to statsmodels is n2 / n1.
The JSON also stores statsmodels' power at the expected n and at n - 1, so the JavaScript power can be checked
to 1e-6, not only the rounded sample size.
"""
import json
import math
import os

from statsmodels.stats.power import NormalIndPower, TTestIndPower, TTestPower

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "sample-reference.json")

TT_IND = TTestIndPower()
TT_ONE = TTestPower()
NORM_IND = NormalIndPower()


def alt(tails):
    return "two-sided" if tails == "two" else "larger"


def power_two_means(d, n1, n2, alpha, tails):
    return TT_IND.power(effect_size=d, nobs1=n1, alpha=alpha, ratio=n2 / n1, alternative=alt(tails))


def power_one_group(dz, n, alpha, tails):
    return TT_ONE.power(effect_size=dz, nobs=n, alpha=alpha, alternative=alt(tails))


def power_props(h, n1, n2, alpha, tails):
    return NORM_IND.power(effect_size=h, nobs1=n1, alpha=alpha, ratio=n2 / n1, alternative=alt(tails))


def solve_two_groups(fn, ratio, target, alpha, tails):
    n1 = 2
    while True:
        n2 = math.ceil(ratio * n1)
        if fn(n1, n2) >= target:
            return n1, n2
        n1 += 1


def solve_one(fn, target):
    n = 2
    while fn(n) < target:
        n += 1
    return n


def case(cid, module, inp, pw, groups, alpha, power, tails, ratio=1.0):
    # pw(n1) returns statsmodels power for the first group size n1 (and for n1 - 1 when minus is True).
    return {
        "id": cid,
        "module": module,
        "input": inp,
        "alpha": alpha,
        "power": power,
        "tails": tails,
        "ratio": ratio,
        "expect": {"groups": groups},
        "sm": {"powerAtN": pw(groups[0]), "powerAtNminus1": pw(groups[0], minus=True)},
    }


def build():
    cases = []

    # Two independent means (d = effect size). Reference table from the plan: R1 to R6.
    two_means = [
        ("R1_d0.2_p0.8", {"d": 0.2}, 0.05, 0.8, "two", 1.0),
        ("R2_d0.5_p0.8", {"d": 0.5}, 0.05, 0.8, "two", 1.0),
        ("R3_d0.8_p0.8", {"d": 0.8}, 0.05, 0.8, "two", 1.0),
        ("R4_d0.5_p0.9", {"d": 0.5, "power": 0.9}, 0.05, 0.9, "two", 1.0),
        ("R7_mean3_sd8", {"meanDiff": 3, "sd": 8}, 0.05, 0.8, "two", 1.0),
        ("two_d0.5_ratio2", {"d": 0.5, "ratio": 2}, 0.05, 0.8, "two", 2.0),
        ("two_d0.5_ratio1over3", {"d": 0.5, "ratio": 1 / 3}, 0.05, 0.8, "two", 1 / 3),
        ("two_d0.35_one_tailed", {"d": 0.35, "tails": "one"}, 0.05, 0.8, "one", 1.0),
        ("two_d0.3_alpha0.01", {"d": 0.3, "alpha": 0.01}, 0.01, 0.8, "two", 1.0),
        ("two_d0.3_alpha0.10", {"d": 0.3, "alpha": 0.1}, 0.1, 0.8, "two", 1.0),
        ("two_d0.2_power0.95", {"d": 0.2, "power": 0.95}, 0.05, 0.95, "two", 1.0),
        ("two_d0.1_power0.8", {"d": 0.1}, 0.05, 0.8, "two", 1.0),
    ]
    for cid, inp, alpha, power, tails, ratio in two_means:
        d = inp["meanDiff"] / inp["sd"] if "sd" in inp else inp["d"]
        n1, n2 = solve_two_groups(lambda a, b, d=d, al=alpha, t=tails: power_two_means(d, a, b, al, t), ratio, power, alpha, tails)

        def pw(n, minus=False, d=d, al=alpha, t=tails, r=ratio):
            k = n - 1 if minus else n
            return power_two_means(d, k, math.ceil(r * k), al, t)

        cases.append(case(cid, "size_two_means", inp, pw, [n1, n2], alpha, power, tails, ratio))

    # Paired means and one-sample tests (dz = mean difference / SD of differences).
    one_group = [
        ("paired_dz0.3", "size_paired_means", {"dz": 0.3}, 0.05, 0.8, "two"),
        ("paired_dz0.5", "size_paired_means", {"dz": 0.5}, 0.05, 0.8, "two"),
        ("paired_dz0.2_alpha0.01", "size_paired_means", {"dz": 0.2, "alpha": 0.01}, 0.01, 0.8, "two"),
        ("one_mean_dz0.5_two", "size_one_mean", {"dz": 0.5}, 0.05, 0.8, "two"),
        ("one_mean_dz0.5_one", "size_one_mean", {"dz": 0.5, "tails": "one"}, 0.05, 0.8, "one"),
        ("one_mean_dz0.8_p0.9", "size_one_mean", {"dz": 0.8, "power": 0.9}, 0.05, 0.9, "two"),
    ]
    for cid, module, inp, alpha, power, tails in one_group:
        dz = inp["dz"]
        n = solve_one(lambda k, dz=dz, al=alpha, t=tails: power_one_group(dz, k, al, t), power)

        def pw(k, minus=False, dz=dz, al=alpha, t=tails):
            return power_one_group(dz, k - 1 if minus else k, al, t)

        cases.append(case(cid, module, inp, pw, [n], alpha, power, tails))

    # Two proportions (Cohen's h, normal approximation).
    props = [
        ("props_0.2_0.35", {"p1": 0.2, "p2": 0.35}, 0.05, 0.8, "two", 1.0),
        ("props_0.5_0.6", {"p1": 0.5, "p2": 0.6}, 0.05, 0.8, "two", 1.0),
        ("props_0.2_0.35_ratio2", {"p1": 0.2, "p2": 0.35, "ratio": 2}, 0.05, 0.8, "two", 2.0),
        ("props_0.1_0.3_power0.9", {"p1": 0.1, "p2": 0.3, "power": 0.9}, 0.05, 0.9, "two", 1.0),
    ]
    for cid, inp, alpha, power, tails, ratio in props:
        h = abs(2 * math.asin(math.sqrt(inp["p1"])) - 2 * math.asin(math.sqrt(inp["p2"])))
        n1, n2 = solve_two_groups(lambda a, b, h=h, al=alpha, t=tails: power_props(h, a, b, al, t), ratio, power, alpha, tails)

        def pw(n, minus=False, h=h, al=alpha, t=tails, r=ratio):
            k = n - 1 if minus else n
            return power_props(h, k, math.ceil(r * k), al, t)

        cases.append(case(cid, "size_two_proportions", inp, pw, [n1, n2], alpha, power, tails, ratio))
    return cases


if __name__ == "__main__":
    cases = build()
    doc = {
        "generator": "tests/golden/make_sample_reference.py",
        "statsmodels": __import__("statsmodels").__version__,
        "note": "n per group (two-group modules) or per pair/person (one-group modules). Two-sided unless tails is 'one'.",
        "cases": cases,
    }
    with open(OUT, "w") as fh:
        json.dump(doc, fh, indent=1)
    for c in cases:
        print(c["id"], c["expect"]["groups"], round(c["sm"]["powerAtN"], 6))
    print("wrote", OUT, len(cases), "cases")
