import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { PencilIcon, PlusIcon, ShieldIcon, TriangleAlertIcon } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

const KIND_LABEL: Record<string, string> = {
  binary: "binary · pass/fail",
  scale: "scale · 1–5",
  rubric: "rubric · 0–5",
};

function CriterionEditor({
  criterion,
  onClose,
}: {
  criterion: Doc<"criteria">;
  onClose: () => void;
}) {
  const update = useMutation(api.criteria.update);
  const [name, setName] = useState(criterion.name);
  const [description, setDescription] = useState(criterion.description);
  const [systemPrompt, setSystemPrompt] = useState(criterion.systemPrompt);
  const [weight, setWeight] = useState(String(criterion.weight));
  const [isGate, setIsGate] = useState(criterion.isGate);

  async function save() {
    await update({
      id: criterion._id,
      name,
      description,
      systemPrompt,
      weight: Number(weight) || 0,
      isGate,
    });
    toast.success(`Saved "${name}". Takes effect on the next run.`);
    onClose();
  }

  return (
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          Edit criterion
          <Badge variant="outline" className="font-mono">
            {criterion.key}
          </Badge>
          <Badge variant="secondary">{KIND_LABEL[criterion.kind] ?? criterion.kind}</Badge>
        </DialogTitle>
        <DialogDescription>
          The judge reads this at run time — edits apply on the next eval, no deploy.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field orientation="responsive">
          <Field>
            <FieldLabel htmlFor="c-name">Display name</FieldLabel>
            <Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field className="sm:max-w-[12rem]">
            <FieldLabel htmlFor="c-weight">Weight {isGate && "(gates ignore)"}</FieldLabel>
            <Input
              id="c-weight"
              value={weight}
              disabled={isGate}
              onChange={(e) => setWeight(e.target.value)}
              className="font-mono"
              inputMode="numeric"
            />
          </Field>
        </Field>
        <Field orientation="horizontal">
          <Switch id="c-gate" checked={isGate} onCheckedChange={setIsGate} />
          <FieldLabel htmlFor="c-gate" className="font-normal">
            Hard gate — any fail forces the overall verdict to FAIL
          </FieldLabel>
        </Field>
        <Field>
          <FieldLabel htmlFor="c-desc">Description (shown to reviewers)</FieldLabel>
          <Textarea
            id="c-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="c-prompt">Judge system prompt</FieldLabel>
          <Textarea
            id="c-prompt"
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            rows={11}
            className="font-mono text-xs leading-relaxed"
          />
          <FieldDescription>
            Ask for JSON-shaped output: rationale, evidenceQuotes, verdict/score, confidence.
          </FieldDescription>
        </Field>
      </FieldGroup>
      <DialogFooter>
        <DialogClose render={<Button variant="outline">Cancel</Button>} />
        <Button onClick={() => void save()}>Save criterion</Button>
      </DialogFooter>
    </DialogContent>
  );
}

function NewCriterionDialog() {
  const create = useMutation(api.criteria.create);
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<"binary" | "scale" | "rubric">("scale");
  const [isGate, setIsGate] = useState(false);
  const [weight, setWeight] = useState("20");
  const [systemPrompt, setSystemPrompt] = useState("");

  function reset() {
    setKey("");
    setName("");
    setDescription("");
    setKind("scale");
    setIsGate(false);
    setWeight("20");
    setSystemPrompt("");
  }

  async function submit() {
    if (!key.trim() || !name.trim()) {
      toast.error("Key and name are required.");
      return;
    }
    try {
      await create({
        key: key.trim(),
        name: name.trim(),
        description: description.trim(),
        kind,
        isGate,
        needsGroundTruth: false,
        weight: Number(weight) || 0,
        systemPrompt: systemPrompt.trim(),
        enabled: true,
      });
      toast.success(`Added "${name}".`);
      reset();
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create criterion.");
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger
        render={
          <Button variant="outline">
            <PlusIcon data-icon="inline-start" />
            New criterion
          </Button>
        }
      />
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New criterion</DialogTitle>
          <DialogDescription>
            Add a check a reviewer cares about (e.g. PCI / card-data handling).
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field orientation="responsive">
            <Field>
              <FieldLabel htmlFor="n-key">Key</FieldLabel>
              <Input
                id="n-key"
                value={key}
                onChange={(e) => setKey(e.target.value.replace(/[^a-z0-9_]/g, ""))}
                placeholder="pci_handling"
                className="font-mono"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="n-name">Display name</FieldLabel>
              <Input
                id="n-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="PCI / card-data handling"
              />
            </Field>
          </Field>
          <Field orientation="responsive">
            <Field>
              <FieldLabel htmlFor="n-kind">Kind</FieldLabel>
              <select
                id="n-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as typeof kind)}
                className="h-8 rounded-md border bg-background px-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <option value="binary">binary · pass/fail</option>
                <option value="scale">scale · 1–5</option>
                <option value="rubric">rubric · 0–5</option>
              </select>
            </Field>
            <Field className="sm:max-w-[10rem]">
              <FieldLabel htmlFor="n-weight">Weight {isGate && "(ignored)"}</FieldLabel>
              <Input
                id="n-weight"
                value={weight}
                disabled={isGate}
                onChange={(e) => setWeight(e.target.value)}
                className="font-mono"
                inputMode="numeric"
              />
            </Field>
          </Field>
          <Field orientation="horizontal">
            <Switch id="n-gate" checked={isGate} onCheckedChange={setIsGate} />
            <FieldLabel htmlFor="n-gate" className="font-normal">
              Hard gate
            </FieldLabel>
          </Field>
          <Field>
            <FieldLabel htmlFor="n-desc">Description</FieldLabel>
            <Textarea
              id="n-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="n-prompt">Judge system prompt</FieldLabel>
            <Textarea
              id="n-prompt"
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              rows={6}
              className="font-mono text-xs leading-relaxed"
              placeholder="You are evaluating a collections call for…"
            />
          </Field>
        </FieldGroup>
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Cancel</Button>} />
          <Button onClick={() => void submit()}>Create criterion</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CriteriaView() {
  const criteria = useQuery(api.criteria.list);
  const update = useMutation(api.criteria.update);
  const [editing, setEditing] = useState<Doc<"criteria"> | null>(null);

  return (
    <div className="px-8 py-6">
      <header className="mb-4 flex items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-xl font-semibold">Criteria</h1>
          <p className="mt-0.5 max-w-[68ch] text-sm text-muted-foreground">
            The legible, editable rubric. Tweak a criterion&apos;s prompt, weight, or gate status
            without touching code — the judge reads these at run time.
          </p>
        </div>
        <NewCriterionDialog />
      </header>

      {criteria === undefined ? (
        <Card>
          <div className="flex flex-col gap-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        </Card>
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Criterion</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Gate</TableHead>
                  <TableHead>Weight</TableHead>
                  <TableHead>Enabled</TableHead>
                  <TableHead className="pr-4 text-right">Edit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {criteria.map((c) => (
                  <TableRow key={c._id}>
                    <TableCell className="pl-4">
                      <div className="font-medium">{c.name}</div>
                      <div className="font-mono text-xs text-muted-foreground">{c.key}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{KIND_LABEL[c.kind] ?? c.kind}</Badge>
                    </TableCell>
                    <TableCell>
                      {c.isGate ? (
                        <Badge variant="outline">
                          <ShieldIcon data-icon="inline-start" />
                          gate
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                      {c.isGate ? "—" : c.weight}
                    </TableCell>
                    <TableCell>
                      <Switch
                        checked={c.enabled}
                        onCheckedChange={(checked) => void update({ id: c._id, enabled: checked })}
                        aria-label={`${c.enabled ? "Disable" : "Enable"} ${c.name}`}
                      />
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setEditing(c)}
                        aria-label={`Edit ${c.name}`}
                      >
                        <PencilIcon />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          <WeightSummary criteria={criteria} />
        </>
      )}

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && <CriterionEditor criterion={editing} onClose={() => setEditing(null)} />}
      </Dialog>
    </div>
  );
}

function WeightSummary({ criteria }: { criteria: Doc<"criteria">[] }) {
  const weightSum = criteria.filter((c) => !c.isGate && c.enabled).reduce((a, c) => a + c.weight, 0);
  return (
    <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
      Sum of scored (non-gate) weights:{" "}
      <span className="font-mono text-foreground">{weightSum}</span>
      {weightSum === 0 && (
        <Badge variant="warn">
          <TriangleAlertIcon data-icon="inline-start" />
          no scored weight
        </Badge>
      )}
      <span>· weights are relative; the quality score normalizes by their sum.</span>
    </div>
  );
}
