"use client";

import { FileMusic, ListChecks, Search, SignalMedium, X } from "lucide-react";
import { useMemo, useState } from "react";
import {
  difficulties,
  practiceStatuses,
  type Difficulty,
  type PracticeStatus,
  type Sheet,
} from "@/lib/library/model";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
} from "@/components/ui/select";
import { useSettings } from "@/components/settings/settings-provider";
import { DifficultyBars, StatusIcon } from "./sheet-markers";
import { SheetPreview } from "./sheet-preview";

type LibraryViewProps = {
  sheets: Sheet[];
  loadError?: string;
  onSelectSheet: (sheet: Sheet) => void;
};

export function LibraryView({
  sheets: allSheets,
  loadError = "",
  onSelectSheet,
}: LibraryViewProps) {
  const { t } = useSettings();
  const [query, setQuery] = useState("");
  const [difficulty, setDifficulty] = useState<"all" | Difficulty>("all");
  const [status, setStatus] = useState<"all" | PracticeStatus>("all");

  // Each filter counts what the other filters and the search leave, so the
  // numbers in a menu say how many sheets picking that option would show.
  const { sheets, difficultyCounts, statusCounts } = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const searched = allSheets.filter(
      (sheet) =>
        normalizedQuery.length === 0 ||
        sheet.title.toLocaleLowerCase().includes(normalizedQuery) ||
        sheet.composer.toLocaleLowerCase().includes(normalizedQuery),
    );
    const byStatus = searched.filter(
      (sheet) => status === "all" || sheet.status === status,
    );
    const byDifficulty = searched.filter(
      (sheet) => difficulty === "all" || sheet.difficulty === difficulty,
    );
    const count = <T extends string>(rows: Sheet[], key: (sheet: Sheet) => T) => {
      const counts = new Map<T | "all", number>([["all", rows.length]]);
      for (const row of rows) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1);
      return counts;
    };

    return {
      sheets: byStatus.filter(
        (sheet) => difficulty === "all" || sheet.difficulty === difficulty,
      ),
      difficultyCounts: count(byStatus, (sheet) => sheet.difficulty),
      statusCounts: count(byDifficulty, (sheet) => sheet.status),
    };
  }, [allSheets, difficulty, query, status]);

  const filtered = difficulty !== "all" || status !== "all";

  return (
    <section className="library-view">
      <div className="library-toolbar">
        <div className="library-search">
          <Search aria-hidden="true" size={16} />
          <Input
            aria-label={t("library.search")}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("library.searchPlaceholder")}
            type="search"
            value={query}
          />
        </div>

        <Select
          onValueChange={(value) =>
            setDifficulty(value as "all" | Difficulty)
          }
          value={difficulty}
        >
          <SelectTrigger
            aria-label={t("library.filterDifficulty")}
            className="library-filter"
            data-active={difficulty !== "all"}
          >
            {difficulty === "all" ? (
              <SignalMedium aria-hidden="true" className="library-filter-icon" />
            ) : (
              <DifficultyBars difficulty={difficulty} />
            )}
            <span>
              {difficulty === "all"
                ? t("library.difficulty")
                : t(`difficulty.${difficulty}`)}
            </span>
          </SelectTrigger>
          <SelectContent
            align="end"
            className="library-filter-menu"
            position="popper"
          >
            <SelectItem aside={difficultyCounts.get("all")} value="all">
              {t("library.allDifficulties")}
            </SelectItem>
            <SelectSeparator />
            {difficulties.map((option) => (
              <SelectItem
                aside={difficultyCounts.get(option) ?? 0}
                key={option}
                value={option}
              >
                <DifficultyBars difficulty={option} />
                {t(`difficulty.${option}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          onValueChange={(value) => setStatus(value as "all" | PracticeStatus)}
          value={status}
        >
          <SelectTrigger
            aria-label={t("library.filterStatus")}
            className="library-filter"
            data-active={status !== "all"}
          >
            {status === "all" ? (
              <ListChecks aria-hidden="true" className="library-filter-icon" />
            ) : (
              <StatusIcon status={status} />
            )}
            <span>
              {status === "all" ? t("library.status") : t(`status.${status}`)}
            </span>
          </SelectTrigger>
          <SelectContent
            align="end"
            className="library-filter-menu"
            position="popper"
          >
            <SelectItem aside={statusCounts.get("all")} value="all">
              {t("library.allStatuses")}
            </SelectItem>
            <SelectSeparator />
            {practiceStatuses.map((option) => (
              <SelectItem
                aside={statusCounts.get(option) ?? 0}
                key={option}
                value={option}
              >
                <StatusIcon status={option} />
                {t(`status.${option}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {filtered ? (
          <Button
            className="library-clear"
            onClick={() => {
              setDifficulty("all");
              setStatus("all");
            }}
            size="sm"
            variant="ghost"
          >
            <X aria-hidden="true" data-icon="inline-start" />
            {t("library.clearFilters")}
          </Button>
        ) : null}
      </div>

      <p className="library-count">
        {t(sheets.length === 1 ? "library.countOne" : "library.countOther", {
          count: sheets.length,
        })}
      </p>

      {loadError ? (
        <div className="library-empty">
          <FileMusic aria-hidden="true" size={24} strokeWidth={1.4} />
          <p>{loadError}</p>
        </div>
      ) : sheets.length > 0 ? (
        <div className="sheet-grid">
          {sheets.map((sheet) => (
            <button
              aria-label={t("library.open", { title: sheet.title })}
              className="sheet-card-button"
              key={sheet.id}
              onClick={() => onSelectSheet(sheet)}
              type="button"
            >
              <Card className="sheet-card" size="sm">
                <SheetPreview sheet={sheet} />
                <CardHeader>
                  <CardTitle>{sheet.title}</CardTitle>
                  <CardDescription>{sheet.composer}</CardDescription>
                </CardHeader>
                <CardFooter className="sheet-card-footer">
                  <Badge variant="outline">
                    <DifficultyBars difficulty={sheet.difficulty} />
                    {t(`difficulty.${sheet.difficulty}`)}
                  </Badge>
                  <Badge variant="secondary">
                    <StatusIcon status={sheet.status} />
                    {t(`status.${sheet.status}`)}
                  </Badge>
                </CardFooter>
              </Card>
            </button>
          ))}
        </div>
      ) : (
        <div className="library-empty">
          <FileMusic aria-hidden="true" size={24} strokeWidth={1.4} />
          <p>
            {allSheets.length === 0
              ? t("library.empty")
              : t("library.noMatch")}
          </p>
        </div>
      )}
    </section>
  );
}
