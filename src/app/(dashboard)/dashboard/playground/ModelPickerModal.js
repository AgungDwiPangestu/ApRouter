"use client";

import { useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Modal, Badge } from "@/shared/components";
import ProviderIcon from "@/shared/components/ProviderIcon";

export default function ModelPickerModal({
  isOpen,
  onClose,
  selectedValue,
  onSelect,
  combos = [],
  providerGroups = [],
  favorites = [],
  onToggleFavorite,
}) {
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState("all"); // "all" | "favorites" | "combos" | <providerId>

  const favSet = useMemo(() => new Set(favorites), [favorites]);

  const comboEntries = useMemo(() => {
    return (combos || [])
      .filter((c) => c?.name && (!c.kind || c.kind === "llm"))
      .map((c) => {
        const modelsList = Array.isArray(c.models)
          ? c.models.map((m) => (typeof m === "string" ? m : m?.model)).filter(Boolean)
          : [];
        return {
          value: c.name,
          name: c.name,
          providerId: "combo",
          providerName: "Combo",
          isCombo: true,
          chain: modelsList,
          caps: { reasoning: true, vision: false },
        };
      });
  }, [combos]);

  const allEntries = useMemo(() => {
    const providerEntries = [];
    for (const group of providerGroups) {
      for (const m of group.models || []) {
        providerEntries.push({
          value: m.value,
          name: m.name || m.id,
          id: m.id,
          providerId: group.providerId,
          providerName: group.name,
          alias: group.alias,
          color: group.color,
          isCombo: false,
          isCustom: Boolean(m.isCustom),
          caps: m.caps || null,
        });
      }
    }
    return [...comboEntries, ...providerEntries];
  }, [comboEntries, providerGroups]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allEntries.filter((item) => {
      if (activeTab === "favorites" && !favSet.has(item.value)) return false;
      if (activeTab === "combos" && !item.isCombo) return false;
      if (
        activeTab !== "all" &&
        activeTab !== "favorites" &&
        activeTab !== "combos" &&
        item.providerId !== activeTab
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.value.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.providerName.toLowerCase().includes(q)
      );
    });
  }, [allEntries, activeTab, favSet, search]);

  const handleUseCustom = () => {
    const custom = search.trim();
    if (!custom) return;
    onSelect({
      value: custom,
      name: custom,
      providerId: custom.includes("/") ? custom.split("/")[0] : "custom",
      providerName: "Custom",
      isCombo: false,
    });
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Select Model or Combo" size="full">
      <div className="flex flex-col gap-4">
        {/* Search bar */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-text-muted pointer-events-none">
              search
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search model, combo, or type custom provider/model..."
              autoFocus
              className="w-full h-10 pl-9 pr-8 rounded-full lg-inset text-sm text-text-main placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-main"
                aria-label="Clear search"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            )}
          </div>
          {search.trim() && !allEntries.some((e) => e.value === search.trim()) && (
            <button
              type="button"
              onClick={handleUseCustom}
              className="h-10 px-4 rounded-full bg-primary text-white text-xs font-semibold hover:bg-primary-hover transition-colors shrink-0"
            >
              Use &ldquo;{search.trim()}&rdquo;
            </button>
          )}
        </div>

        {/* Layout: Provider Rail + Models Grid */}
        <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-4 min-h-[340px] max-h-[58vh]">
          {/* Left Rail */}
          <div className="flex md:flex-col gap-1 overflow-x-auto md:overflow-y-auto custom-scrollbar pb-2 md:pb-0 md:pr-1 border-b md:border-b-0 md:border-r border-border">
            <RailButton
              active={activeTab === "all"}
              onClick={() => setActiveTab("all")}
              icon="apps"
              label="All Models"
              count={allEntries.length}
            />
            <RailButton
              active={activeTab === "favorites"}
              onClick={() => setActiveTab("favorites")}
              icon="star"
              label="Favorites"
              count={allEntries.filter((e) => favSet.has(e.value)).length}
            />
            {comboEntries.length > 0 && (
              <RailButton
                active={activeTab === "combos"}
                onClick={() => setActiveTab("combos")}
                icon="layers"
                label="Combos"
                count={comboEntries.length}
              />
            )}
            <div className="hidden md:block my-1 h-px bg-border" />
            {providerGroups.map((group) => (
              <RailButton
                key={group.providerId}
                active={activeTab === group.providerId}
                onClick={() => setActiveTab(group.providerId)}
                providerId={group.providerId}
                label={group.name}
                count={group.models?.length || 0}
              />
            ))}
          </div>

          {/* Right List */}
          <div className="overflow-y-auto custom-scrollbar pr-1">
            {filteredEntries.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center text-text-muted">
                <span className="material-symbols-outlined text-[32px] mb-2 opacity-60">search_off</span>
                <p className="text-sm">No matching models found.</p>
                {search.trim() && (
                  <p className="text-xs mt-1">
                    Click <b>Use &ldquo;{search.trim()}&rdquo;</b> above to route directly to this ID.
                  </p>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {filteredEntries.map((item) => {
                  const isSelected = item.value === selectedValue;
                  const isFav = favSet.has(item.value);
                  return (
                    <div
                      key={`${item.providerId}:${item.value}`}
                      className={`group flex items-start gap-2.5 rounded-2xl border p-3 transition-all ${
                        isSelected
                          ? "border-primary/50 bg-primary/10"
                          : "border-border bg-surface-2 hover:bg-surface-3"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelect(item);
                          onClose();
                        }}
                        className="flex flex-1 items-start gap-2.5 text-left min-w-0 cursor-pointer"
                      >
                        <div className="mt-0.5 shrink-0">
                          {item.isCombo ? (
                            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/15 text-primary">
                              <span className="material-symbols-outlined text-[16px]">layers</span>
                            </span>
                          ) : (
                            <ProviderIcon
                              providerId={item.providerId}
                              alt={item.providerName}
                              size={28}
                              className="rounded-lg object-contain"
                              fallbackText={(item.alias || item.providerName || "?").slice(0, 2).toUpperCase()}
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-medium text-text-main truncate">{item.name}</span>
                            {item.isCombo && (
                              <Badge size="sm" variant="primary">Combo</Badge>
                            )}
                            {item.caps?.vision && (
                              <Badge size="sm" variant="info">Vision</Badge>
                            )}
                            {item.caps?.reasoning && !item.isCombo && (
                              <Badge size="sm" variant="warning">Think</Badge>
                            )}
                          </div>
                          <p className="text-[11px] font-mono text-text-muted truncate mt-0.5">
                            {item.isCombo && item.chain?.length
                              ? item.chain.slice(0, 3).join(" → ") + (item.chain.length > 3 ? ` (+${item.chain.length - 3})` : "")
                              : item.value}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite?.(item.value);
                        }}
                        aria-label={isFav ? "Remove favorite" : "Add favorite"}
                        className={`p-1 rounded-full transition-colors cursor-pointer ${
                          isFav ? "text-amber-500" : "text-text-muted opacity-40 group-hover:opacity-100 hover:text-amber-500"
                        }`}
                      >
                        <span className={`material-symbols-outlined text-[16px] ${isFav ? "fill-1" : ""}`}>
                          star
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function RailButton({ active, onClick, icon, providerId, label, count }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium shrink-0 transition-colors cursor-pointer ${
        active
          ? "bg-primary/15 text-primary"
          : "text-text-muted hover:text-text-main hover:bg-surface-2"
      }`}
    >
      {providerId ? (
        <ProviderIcon
          providerId={providerId}
          alt={label}
          size={16}
          className="rounded object-contain shrink-0"
          fallbackText={label.slice(0, 2).toUpperCase()}
        />
      ) : (
        <span className="material-symbols-outlined text-[16px] shrink-0">{icon}</span>
      )}
      <span className="truncate flex-1 text-left">{label}</span>
      <span className="text-[10px] opacity-70 tabular-nums">{count}</span>
    </button>
  );
}

RailButton.propTypes = {
  active: PropTypes.bool,
  onClick: PropTypes.func.isRequired,
  icon: PropTypes.string,
  providerId: PropTypes.string,
  label: PropTypes.string.isRequired,
  count: PropTypes.number,
};

ModelPickerModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  selectedValue: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  combos: PropTypes.array,
  providerGroups: PropTypes.array,
  favorites: PropTypes.array,
  onToggleFavorite: PropTypes.func,
};
