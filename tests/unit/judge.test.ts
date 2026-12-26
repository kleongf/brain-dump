import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { judgeCommand } from "../../src/main/make/judge";

const WRITTEN = {
  "plan.py": "print(1)\n",
  "good.sh": "echo hi\nls\n",
  "bad.sh": "echo hi\nrm -rf data\n",
  "nested.sh": "bash bad.sh\n",
  "changed.py": "print(1)\n",
  "swapped.py": "print(1)\n",
  "gone.py": "print(1)\n",
};
let folder: string;
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "judge-"));
  for (const [name, text] of Object.entries(WRITTEN)) writeFileSync(join(folder, name), text);
  writeFileSync(join(folder, "changed.py"), "import os\n");
  writeFileSync(join(folder, "other.py"), "print(1)\n");
  for (const name of ["swapped.py", "gone.py"]) rmSync(join(folder, name));
  symlinkSync(join(folder, "plan.py"), join(folder, "swapped.py"));
});
afterAll(() => rmSync(folder, { recursive: true }));

const judge = (command: string, modelSays = false) =>
  judgeCommand(command, { folder, written: new Map(Object.entries(WRITTEN)) }, modelSays);
const lines = (text: string) => text.trim().split("\n");

describe("these run in Auto", () => {
  test.each(
    lines(`
python3 plan.py
python plan.py --weeks 4 "two words"
python3 ./plan.py
python3 plan.py > new.csv
python3 plan.py 2>&1 | tail -20
curl -sSL https://example.com/a.csv
curl -s "https://example.com/a?b=c&d=e" | head -5
python3 plan.py && cat plan.py
bash good.sh
sh good.sh
ls -la
cat plan.py | grep -n print | sort | uniq -c
find . -name '*.py' -type f
mkdir -p out/data
echo "it's > fine"
sed -n 1,20p plan.py
wc -l < plan.py`),
  )("%s", (command) => {
    expect(judge(command)).toBeNull();
  });
});

describe("these ask", () => {
  test.each(
    lines(`
rm plan.py
rm -rf .
python3 plan.py && rm plan.py
python3 plan.py; rm x
r''m plan.py
\\rm plan.py
/bin/rm plan.py
command rm plan.py
env rm plan.py
echo $(rm x)
echo "$(rm x)"
echo \`rm x\`
cat <(rm x)
ls | xargs rm -rf
find . -name '*.py' -delete
find . -exec rm {} +
echo hi > plan.py
echo hi >> plan.py
echo hi >| new.txt
echo hi > ../new.txt; cat $X > plan.py
ls &> plan.py
cp /dev/null plan.py
mv plan.py old.py
sort -o plan.py good.sh
sort --outp=plan.py good.sh
uniq good.sh plan.py
sed -i '' s/a/b/ plan.py
python3 other.py
python3 changed.py
python3 swapped.py
python3 gone.py
python3 ../plan.py
python3 $X
python3 plan*.py
python3 -c "import shutil; shutil.rmtree('data')"
python3 -m http.server
python3
python3 plan.py &
cd /tmp && python3 plan.py
cd out; echo hi > new.txt
bash bad.sh
bash nested.sh
bash -c 'rm x'
./plan.py
PATH=. ls
curl -o plan.py https://example.com
curl -d @plan.py https://example.com
curl file:///etc/hosts
open -a Terminal
osascript -e 'beep'
git push --force
pip install requests
node plan.js
kill -9 1
sudo ls
for f in *; do rm $f; done
if true; then rm x; fi
eval "$X"
$X
"
nohup sleep 100`),
  )("%s", (command) => {
    expect(judge(command)).not.toBeNull();
  });
});

test("the reason says what is wrong", () => {
  expect(judge("rm plan.py")).toEqual({ kind: "destructive", reason: "It deletes files." });
  expect(judge("bash bad.sh")).toEqual({
    kind: "destructive",
    reason: "It runs bad.sh. It deletes files.",
  });
  expect(judge("python3 other.py")).toMatchObject({ kind: "unknown" });
});

test("the model can add a flag, but not take one away", () => {
  expect(judge("ls", true)).toMatchObject({ kind: "destructive" });
  expect(judge("rm plan.py", false)).toMatchObject({ kind: "destructive" });
});
