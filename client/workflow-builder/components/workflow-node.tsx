import React, { useState, useEffect } from "react";
import { Handle, Position, useReactFlow, NodeProps } from "reactflow";
import { useCanvasWorkflow } from "../../lib/canvas-workflow-context";

// Category color mapping
const getCategoryColors = (category: string) => {
  const colorMap: Record<
    string,
    { bg: string; border: string; text: string; icon: string }
  > = {
    Triggers: {
      bg: "bg-blue-500/20",
      border: "border-blue-500/30",
      text: "text-blue-400",
      icon: "bg-blue-500",
    },
    Conditions: {
      bg: "bg-green-500/20",
      border: "border-green-500/30",
      text: "text-green-400",
      icon: "bg-green-500",
    },
    Actions: {
      bg: "bg-purple-500/20",
      border: "border-purple-500/30",
      text: "text-purple-400",
      icon: "bg-purple-500",
    },
    "AI Blocks": {
      bg: "bg-pink-500/20",
      border: "border-pink-500/30",
      text: "text-pink-400",
      icon: "bg-pink-500",
    },
    "Security & Governance": {
      bg: "bg-red-500/20",
      border: "border-red-500/30",
      text: "text-red-400",
      icon: "bg-red-500",
    },
    "Utility & Data": {
      bg: "bg-yellow-500/20",
      border: "border-yellow-500/30",
      text: "text-yellow-400",
      icon: "bg-yellow-500",
    },
  };

  return (
    colorMap[category] || {
      bg: "bg-gray-500/20",
      border: "border-gray-500/30",
      text: "text-gray-400",
      icon: "bg-gray-500",
    }
  );
};

// Define the WorkflowNodeData interface
export interface WorkflowNodeData {
  label: string;
  description?: string;
  category: string;
  icon: string;
  hasWarning?: boolean;
  isLocked?: boolean;
  selectedFormGroup?: string;
  selectedElementId?: string;
  selectedElementIds?: string[];
  targetPageId?: string;
  targetElementId?: string;
  url?: string;
  openInNewTab?: boolean;
  acceptedTypes?: string[];
  maxFileSize?: number;
  allowMultiple?: boolean;
  dateFormat?: string;
  validationRules?: {
    required?: boolean;
    futureOnly?: boolean;
    pastOnly?: boolean;
    businessDaysOnly?: boolean;
    noLeapYear?: boolean;
    minDate?: string;
    maxDate?: string;
  };
  tableName?: string;
  triggerType?: string;
  // DbFind configuration properties
  conditions?: Array<{
    field: string;
    operator: string;
    value: any;
    logic?: string;
  }>;
  orderBy?: Array<{
    field: string;
    direction: string;
  }>;
  limit?: number;
  offset?: number;
  columns?: string[];
  dataMapping?: Record<string, any>;
  // DbUpdate configuration properties
  updateData?: Record<string, any>;
  whereConditions?: Array<{
    field: string;
    operator: string;
    value: any;
    logic?: string;
  }>;
  returnUpdatedRecords?: boolean;
  // NotifyToast configuration properties
  message?: string;
  title?: string;
  variant?: "default" | "destructive" | "success";
  duration?: number;
  position?: string;

  // Match configuration properties
  leftValue?: string;
  rightValue?: string;
  comparisonType?: "text" | "number" | "date" | "list";
  operator?: string;
  options?: {
    ignoreCase?: boolean;
    trimSpaces?: boolean;
    allowPartialMatches?: boolean;
  };
}

const WorkflowNode: React.FC<NodeProps<WorkflowNodeData>> = ({
  id,
  data,
  selected,
}) => {
  const { setNodes } = useReactFlow();
  const { formGroups: formGroupsFromContext } = useCanvasWorkflow();
  const [formGroups, setFormGroups] = useState<
    Array<{ id: string; name: string; elementIds: string[] }>
  >([]);
  const [formElements, setFormElements] = useState<
    Array<{ id: string; name: string; type: string }>
  >([]);
  const [appId, setAppId] = useState<string | null>(null);
  const [pages, setPages] = useState<Array<{ id: string; name: string }>>([]);

  // Helper function to update node data
  const updateNodeData = (key: string, value: any) => {
    setNodes((nodes) =>
      nodes.map((node) =>
        node.id === id
          ? {
              ...node,
              data: { ...node.data, [key]: value },
            }
          : node
      )
    );
  };

  // Fetch form groups and elements for the current app
  useEffect(() => {
    const fetchFormData = async () => {
      try {
        // Get appId from URL or context
        const urlParams = new URLSearchParams(window.location.search);
        const currentAppId = urlParams.get("appId");

        if (!currentAppId) return;

        setAppId(currentAppId);

        // Fetch canvas data to get form groups and elements
        const token = localStorage.getItem("authToken");
        console.log("🔑 [WF-NODE] Using auth token:", token ? "YES" : "NO");

        const response = await fetch(`/api/canvas/${currentAppId}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        });

        if (response.ok) {
          const canvasData = await response.json();
          console.log("📋 [WF-NODE] Canvas data received:", canvasData);

          // Extract form groups from canvas state - FIXED: Parse if string
          let canvasState = canvasData.data?.canvasState;
          console.log("📋 [WF-NODE] Canvas state type:", typeof canvasState);

          // Parse if it's a string
          if (typeof canvasState === "string") {
            try {
              canvasState = JSON.parse(canvasState);
              console.log("📋 [WF-NODE] Parsed canvas state from string");
            } catch (e) {
              console.error("❌ [WF-NODE] Failed to parse canvas state:", e);
              canvasState = null;
            }
          }

          console.log("📋 [WF-NODE] Canvas state:", canvasState);
          console.log(
            "📋 [WF-NODE] Canvas state pages:",
            canvasState?.pages?.length || 0
          );

          if (canvasState?.pages) {
            const allGroups: Array<{
              id: string;
              name: string;
              elementIds: string[];
            }> = [];
            const allElements: Array<{
              id: string;
              name: string;
              type: string;
            }> = [];

            canvasState.pages.forEach((page: any, pageIndex: number) => {
              console.log(`📋 [WF-NODE] Processing page ${pageIndex}:`, page);

              // Get form groups (type: "form")
              if (page.groups) {
                console.log(
                  `📋 [WF-NODE] Page ${pageIndex} groups:`,
                  page.groups
                );
                const pageFormGroups = page.groups
                  .filter((group: any) => group.type === "form")
                  .map((group: any) => ({
                    id: group.id,
                    name: group.name,
                    elementIds: group.elementIds || [],
                  }));
                console.log(
                  `📝 [WF-NODE] Page ${pageIndex} form groups:`,
                  pageFormGroups
                );
                allGroups.push(...pageFormGroups);
              } else {
                console.log(`📋 [WF-NODE] Page ${pageIndex} has no groups`);
              }

              // Get form elements
              if (page.elements) {
                console.log(
                  `📋 [WF-NODE] Page ${pageIndex} elements:`,
                  page.elements.length
                );
                const pageFormElements = page.elements
                  .filter((element: any) =>
                    [
                      "TEXT_FIELD",
                      "TEXT_AREA",
                      "DROPDOWN",
                      "CHECKBOX",
                      "RADIO_BUTTON",
                      "DATE_FIELD",
                      "EMAIL_FIELD",
                      "PHONE_FIELD",
                      "NUMBER_FIELD",
                      "textfield", // Add lowercase variants
                      "textarea",
                      "checkbox",
                    ].includes(element.type)
                  )
                  .map((element: any) => ({
                    id: element.id,
                    name:
                      element.properties?.label ||
                      element.properties?.placeholder ||
                      element.properties?.name ||
                      element.id,
                    type: element.type,
                  }));
                console.log(
                  `🔧 [WF-NODE] Page ${pageIndex} form elements:`,
                  pageFormElements
                );
                allElements.push(...pageFormElements);
              } else {
                console.log(`📋 [WF-NODE] Page ${pageIndex} has no elements`);
              }
            });

            // Extract pages for page.redirect dropdown
            const allPages = canvasState.pages.map((page: any) => ({
              id: page.id,
              name: page.name || `Page ${page.id}`,
            }));

            console.log("📝 [WF-NODE] Final form groups:", allGroups);
            console.log("🔧 [WF-NODE] Final form elements:", allElements);
            console.log("📄 [WF-NODE] Final pages:", allPages);
            console.log(
              "🎯 [WF-NODE] SUMMARY - Form groups found:",
              allGroups.length
            );
            allGroups.forEach((group, index) => {
              console.log(
                `  📝 Form Group ${index + 1}:`,
                group.name,
                `(${group.elementIds.length} elements)`
              );
            });

            setFormGroups(allGroups);
            setFormElements(allElements);
            setPages(allPages);
          } else {
            console.warn("📋 [WF-NODE] No canvas state or pages found");
          }
        } else {
          console.error(
            "❌ [WF-NODE] Failed to fetch canvas data:",
            response.status
          );
          if (response.status === 401) {
            console.log(
              "🔒 [WF-NODE] Authentication failed, redirecting to login"
            );
            window.location.href = "/";
            return;
          } else if (response.status === 403) {
            console.error(
              "🔒 [WF-NODE] Access denied - insufficient permissions"
            );
          } else if (response.status === 404) {
            console.error("📄 [WF-NODE] Canvas data not found");
          } else if (response.status >= 500) {
            console.error("🔥 [WF-NODE] Server error - please try again later");
          } else {
            console.error(`🔥 [WF-NODE] Unexpected error: ${response.status}`);
          }
        }
      } catch (error) {
        console.error("🌐 [WF-NODE] Network error fetching form data:", error);
      }
    };

    fetchFormData();
  }, []);

  // Listen for form group updates from canvas
  useEffect(() => {
    const handleFormGroupsUpdated = (event: any) => {
      console.log(
        "🔄 [WF-NODE] Form groups updated event received:",
        event.detail
      );
      const updatedFormGroups = event.detail || [];
      setFormGroups(updatedFormGroups);
      console.log(
        "📝 [WF-NODE] Updated form groups state:",
        updatedFormGroups.length
      );
    };

    // Add event listener
    window.addEventListener("formGroupsUpdated", handleFormGroupsUpdated);
    console.log("👂 [WF-NODE] Listening for form group updates");

    // Initial load of form groups from context if available
    if (formGroupsFromContext && formGroupsFromContext.length > 0) {
      console.log(
        "🔄 [WF-NODE] Loading initial form groups from context:",
        formGroupsFromContext.length
      );
      setFormGroups(formGroupsFromContext);
    }

    // Cleanup
    return () => {
      window.removeEventListener("formGroupsUpdated", handleFormGroupsUpdated);
      console.log("🧹 [WF-NODE] Removed form group update listener");
    };
  }, [formGroupsFromContext]);

  // Manual refresh function for debugging
  const refreshFormGroups = async () => {
    console.log("🔄 [WF-NODE] Manual refresh triggered");
    const urlParams = new URLSearchParams(window.location.search);
    const currentAppId = urlParams.get("appId");

    if (!currentAppId) return;

    try {
      const token = localStorage.getItem("authToken");
      const response = await fetch(`/api/canvas/${currentAppId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });

      if (response.ok) {
        const canvasData = await response.json();
        let canvasState = canvasData.data?.canvasState;

        // FIXED: Parse if it's a string
        if (typeof canvasState === "string") {
          try {
            canvasState = JSON.parse(canvasState);
          } catch (e) {
            console.error(
              "❌ [WF-NODE] Failed to parse canvas state in refresh:",
              e
            );
            canvasState = null;
          }
        }

        if (canvasState?.pages) {
          const allGroups: Array<{
            id: string;
            name: string;
            elementIds: string[];
          }> = [];

          canvasState.pages.forEach((page: any) => {
            if (page.groups) {
              const pageFormGroups = page.groups
                .filter((group: any) => group.type === "form")
                .map((group: any) => ({
                  id: group.id,
                  name: group.name,
                  elementIds: group.elementIds || [],
                }));
              allGroups.push(...pageFormGroups);
            }
          });

          setFormGroups(allGroups);
          console.log(
            "🔄 [WF-NODE] Manual refresh complete:",
            allGroups.length,
            "form groups"
          );
        }
      }
    } catch (error) {
      console.error("❌ [WF-NODE] Manual refresh failed:", error);
    }
  };

  // Get category colors
  const colors = getCategoryColors(data.category);

  return (
    <div
      className={`relative min-w-[200px] max-w-[300px] p-3 ${
        colors.bg
      } border-2 ${
        colors.border
      } rounded-lg shadow-sm transition-all duration-200 ${
        selected ? "ring-2 ring-blue-500" : ""
      }`}
    >
      {/* Node content */}
      <div className="flex items-center gap-2 mb-2">
        <div className="p-1 rounded bg-white/20">
          <div className={`w-4 h-4 ${colors.icon} rounded`} />
        </div>
        <div className="flex-1 min-w-0">
          <div className={`text-sm font-medium ${colors.text} truncate`}>
            {data.label}
          </div>
          {data.description && (
            <div className={`text-xs ${colors.text} opacity-70 truncate`}>
              {data.description}
            </div>
          )}
        </div>
      </div>

      {/* OnClick Configuration */}
      {data.label === "onClick" && (
        <div className="mt-2 w-full space-y-3">
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Trigger Type:</div>
            <select
              value={data.triggerType || "click"}
              onChange={(e) => {
                const value = e.target.value;
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? {
                          ...node,
                          data: { ...node.data, triggerType: value },
                        }
                      : node
                  )
                );
              }}
              className="w-full h-6 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="click">Click Event</option>
              <option value="submit">Submit Event</option>
              <option value="drop">Drop Event</option>
              <option value="hover">Hover Event</option>
              <option value="focus">Focus Event</option>
            </select>
          </div>

          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">
              Available Context Variables:
            </div>
            <div className="text-blue-600 dark:text-blue-400 space-y-1">
              <div>• {`{{context.elementId}}`} - Clicked element ID</div>
              <div>• {`{{context.timestamp}}`} - Click timestamp</div>
              <div>• {`{{context.userName}}`} - Current user name</div>
              {data.triggerType === "submit" && (
                <div>• {`{{context.formData}}`} - Form submission data</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* OnSubmit Configuration */}
      {data.label === "onSubmit" && (
        <div className="mt-2 w-full space-y-3">
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Form Group:</div>
            <select
              value={data.selectedFormGroup || ""}
              onChange={(e) => {
                const value = e.target.value;
                console.log("🎯 [ON-SUBMIT] Form group selected:", value);
                console.log(
                  "🎯 [ON-SUBMIT] Available form groups:",
                  formGroups
                );
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? {
                          ...node,
                          data: { ...node.data, selectedFormGroup: value },
                        }
                      : node
                  )
                );
              }}
              className="w-full h-6 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="">
                {formGroups.length === 0
                  ? "No form groups found..."
                  : "Select form group..."}
              </option>
              {formGroups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name} ({group.elementIds?.length || 0} fields)
                </option>
              ))}
            </select>
            <button
              onClick={refreshFormGroups}
              className="w-full h-6 px-2 text-xs bg-blue-500 text-white rounded hover:bg-blue-600 transition-colors"
              title="Refresh form groups from canvas"
            >
              🔄 Refresh Form Groups
            </button>
            <div className="text-xs text-gray-500">
              Form groups found: {formGroups.length}
            </div>
          </div>
        </div>
      )}

      {/* IsFilled Configuration */}
      {data.label === "isFilled" && (
        <div className="mt-2 w-full space-y-3">
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Form Group:</div>
            <select
              value={data.selectedFormGroup || ""}
              onChange={(e) => {
                const value = e.target.value;
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? {
                          ...node,
                          data: { ...node.data, selectedFormGroup: value },
                        }
                      : node
                  )
                );
              }}
              className="w-full h-6 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="">Select form group...</option>
              {formGroups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
          </div>

          {data.selectedFormGroup && (
            <div className="space-y-2">
              <div className="text-xs text-muted-foreground">
                Elements to Check:
              </div>
              <div className="space-y-1 max-h-20 overflow-y-auto">
                {(() => {
                  const selectedGroup = formGroups.find(
                    (g) => g.id === data.selectedFormGroup
                  );
                  const groupElements = selectedGroup
                    ? formElements.filter((el) =>
                        selectedGroup.elementIds.includes(el.id)
                      )
                    : [];

                  return groupElements.map((element) => (
                    <label
                      key={element.id}
                      className="flex items-center space-x-2"
                    >
                      <input
                        type="checkbox"
                        checked={(data.selectedElementIds || []).includes(
                          element.id
                        )}
                        onChange={(e) => {
                          const currentIds = data.selectedElementIds || [];
                          const newIds = e.target.checked
                            ? [...currentIds, element.id]
                            : currentIds.filter((id) => id !== element.id);

                          setNodes((nodes) =>
                            nodes.map((node) =>
                              node.id === id
                                ? {
                                    ...node,
                                    data: {
                                      ...node.data,
                                      selectedElementIds: newIds,
                                    },
                                  }
                                : node
                            )
                          );
                        }}
                        className="w-3 h-3"
                      />
                      <span
                        className="text-xs"
                        title={`${element.name} (${element.type})`}
                      >
                        {element.name}
                      </span>
                    </label>
                  ));
                })()}
              </div>
            </div>
          )}
        </div>
      )}

      {/* DbCreate Configuration */}
      {data.label === "db.create" && (
        <div className="mt-2 w-full space-y-3">
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Table Name:</div>
            <input
              type="text"
              placeholder="form_data"
              value={data.tableName || ""}
              onChange={(e) => {
                const value = e.target.value;
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? {
                          ...node,
                          data: { ...node.data, tableName: value },
                        }
                      : node
                  )
                );
              }}
              className="w-full h-6 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
              maxLength={50}
            />
            <div className="text-xs text-muted-foreground">
              Final table: app_{appId || "X"}_{data.tableName || "table_name"}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">
              Form Data Mapping:
            </div>
            <div className="text-xs text-blue-600 dark:text-blue-400 space-y-1">
              <div>• Automatically maps form fields to table columns</div>
              <div>• Creates table on first submission</div>
              <div>• Inserts data on subsequent submissions</div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">
              Available Context Variables:
            </div>
            <div className="text-blue-600 dark:text-blue-400 space-y-1">
              <div>
                • {`{{context.formData.fieldName}}`} - Form field values
              </div>
              <div>• {`{{context.recordId}}`} - Database record ID</div>
              <div>• {`{{context.userName}}`} - Current user name</div>
              <div>• {`{{context.timestamp}}`} - Current timestamp</div>
            </div>
          </div>
        </div>
      )}

      {/* DbFind Configuration */}
      {data.label === "db.find" && (
        <div className="mt-2 w-full space-y-3">
          {/* Table Selection */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Table Name:</div>
            <input
              type="text"
              placeholder="app_1_form_data"
              value={data.tableName || ""}
              onChange={(e) => {
                const value = e.target.value;
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? {
                          ...node,
                          data: { ...node.data, tableName: value },
                        }
                      : node
                  )
                );
              }}
              className="w-full h-6 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
              maxLength={100}
            />
          </div>

          {/* WHERE Conditions */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">
              WHERE Conditions:
            </div>
            <div className="space-y-2 max-h-32 overflow-y-auto">
              {(data.conditions || []).map((condition, index) => (
                <div key={index} className="flex gap-1 items-center">
                  <input
                    type="text"
                    placeholder="field"
                    value={condition.field || ""}
                    onChange={(e) => {
                      const newConditions = [...(data.conditions || [])];
                      newConditions[index] = {
                        ...condition,
                        field: e.target.value,
                      };
                      setNodes((nodes) =>
                        nodes.map((node) =>
                          node.id === id
                            ? {
                                ...node,
                                data: {
                                  ...node.data,
                                  conditions: newConditions,
                                },
                              }
                            : node
                        )
                      );
                    }}
                    className="flex-1 h-6 px-1 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <select
                    value={condition.operator || "="}
                    onChange={(e) => {
                      const newConditions = [...(data.conditions || [])];
                      newConditions[index] = {
                        ...condition,
                        operator: e.target.value,
                      };
                      setNodes((nodes) =>
                        nodes.map((node) =>
                          node.id === id
                            ? {
                                ...node,
                                data: {
                                  ...node.data,
                                  conditions: newConditions,
                                },
                              }
                            : node
                        )
                      );
                    }}
                    className="h-6 px-1 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="=">=</option>
                    <option value="!=">!=</option>
                    <option value=">">&gt;</option>
                    <option value="<">&lt;</option>
                    <option value=">=">&gt;=</option>
                    <option value="<=">&lt;=</option>
                    <option value="LIKE">LIKE</option>
                    <option value="IN">IN</option>
                  </select>
                  <input
                    type="text"
                    placeholder="value or context.field"
                    value={condition.value || ""}
                    onChange={(e) => {
                      const newConditions = [...(data.conditions || [])];
                      newConditions[index] = {
                        ...condition,
                        value: e.target.value,
                      };
                      setNodes((nodes) =>
                        nodes.map((node) =>
                          node.id === id
                            ? {
                                ...node,
                                data: {
                                  ...node.data,
                                  conditions: newConditions,
                                },
                              }
                            : node
                        )
                      );
                    }}
                    className="flex-1 h-6 px-1 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <button
                    onClick={() => {
                      const newConditions = (data.conditions || []).filter(
                        (_, i) => i !== index
                      );
                      setNodes((nodes) =>
                        nodes.map((node) =>
                          node.id === id
                            ? {
                                ...node,
                                data: {
                                  ...node.data,
                                  conditions: newConditions,
                                },
                              }
                            : node
                        )
                      );
                    }}
                    className="h-6 w-6 text-xs text-red-400 hover:text-red-300 flex items-center justify-center"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <button
              onClick={() => {
                const newConditions = [
                  ...(data.conditions || []),
                  { field: "", operator: "=", value: "", logic: "AND" },
                ];
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? {
                          ...node,
                          data: { ...node.data, conditions: newConditions },
                        }
                      : node
                  )
                );
              }}
              className="w-full h-6 text-xs text-blue-400 hover:text-blue-300 border border-dashed border-blue-400/30 rounded"
            >
              + Add Condition
            </button>
          </div>

          {/* Pagination */}
          <div className="flex gap-2">
            <div className="flex-1 space-y-1">
              <div className="text-xs text-muted-foreground">Limit:</div>
              <input
                type="number"
                placeholder="100"
                value={data.limit || ""}
                onChange={(e) => {
                  const value = parseInt(e.target.value) || undefined;
                  setNodes((nodes) =>
                    nodes.map((node) =>
                      node.id === id
                        ? {
                            ...node,
                            data: { ...node.data, limit: value },
                          }
                        : node
                    )
                  );
                }}
                className="w-full h-6 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
                min="1"
                max="1000"
              />
            </div>
            <div className="flex-1 space-y-1">
              <div className="text-xs text-muted-foreground">Offset:</div>
              <input
                type="number"
                placeholder="0"
                value={data.offset || ""}
                onChange={(e) => {
                  const value = parseInt(e.target.value) || undefined;
                  setNodes((nodes) =>
                    nodes.map((node) =>
                      node.id === id
                        ? {
                            ...node,
                            data: { ...node.data, offset: value },
                          }
                        : node
                    )
                  );
                }}
                className="w-full h-6 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
                min="0"
              />
            </div>
          </div>
        </div>
      )}

      {/* DbUpdate Configuration */}
      {data.label === "db.update" && (
        <div className="mt-2 w-full space-y-3">
          {/* Table Selection */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Table Name:</div>
            <input
              type="text"
              placeholder="app_1_form_data"
              value={data.tableName || ""}
              onChange={(e) => {
                const value = e.target.value;
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? {
                          ...node,
                          data: { ...node.data, tableName: value },
                        }
                      : node
                  )
                );
              }}
              className="w-full h-6 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
              maxLength={100}
            />
          </div>

          {/* Update Data Mapping */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Update Fields:</div>
            <div className="space-y-1 max-h-24 overflow-y-auto">
              {(data.updateData ? Object.entries(data.updateData) : []).map(
                ([column, value], index) => (
                  <div key={index} className="flex gap-1">
                    <input
                      type="text"
                      placeholder="column"
                      value={column || ""}
                      onChange={(e) => {
                        const newValue = e.target.value;
                        const currentData = data.updateData || {};
                        const newData = { ...currentData };

                        // Remove old key and add new key
                        delete newData[column];
                        if (newValue) {
                          newData[newValue] = value;
                        }

                        setNodes((nodes) =>
                          nodes.map((node) =>
                            node.id === id
                              ? {
                                  ...node,
                                  data: { ...node.data, updateData: newData },
                                }
                              : node
                          )
                        );
                      }}
                      className="flex-1 h-5 px-1 text-xs border rounded bg-background/50"
                    />
                    <input
                      type="text"
                      placeholder="{{context.value}}"
                      value={value || ""}
                      onChange={(e) => {
                        const newValue = e.target.value;
                        const currentData = data.updateData || {};
                        const newData = { ...currentData, [column]: newValue };

                        setNodes((nodes) =>
                          nodes.map((node) =>
                            node.id === id
                              ? {
                                  ...node,
                                  data: { ...node.data, updateData: newData },
                                }
                              : node
                          )
                        );
                      }}
                      className="flex-1 h-5 px-1 text-xs border rounded bg-background/50"
                    />
                    <button
                      onClick={() => {
                        const currentData = data.updateData || {};
                        const newData = { ...currentData };
                        delete newData[column];

                        setNodes((nodes) =>
                          nodes.map((node) =>
                            node.id === id
                              ? {
                                  ...node,
                                  data: { ...node.data, updateData: newData },
                                }
                              : node
                          )
                        );
                      }}
                      className="w-5 h-5 text-xs text-red-400 hover:text-red-300"
                    >
                      ×
                    </button>
                  </div>
                )
              )}
            </div>
            <button
              onClick={() => {
                const currentData = data.updateData || {};
                const newData = { ...currentData, "": "" };

                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? {
                          ...node,
                          data: { ...node.data, updateData: newData },
                        }
                      : node
                  )
                );
              }}
              className="w-full h-5 text-xs text-blue-400 hover:text-blue-300 border border-dashed border-blue-400/30 rounded"
            >
              + Add Field
            </button>
          </div>

          {/* WHERE Conditions */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">
              WHERE Conditions (Required):
            </div>
            <div className="space-y-1 max-h-20 overflow-y-auto">
              {(data.whereConditions || []).map((condition, index) => (
                <div key={index} className="flex gap-1 text-xs">
                  <input
                    type="text"
                    placeholder="field"
                    value={condition.field || ""}
                    onChange={(e) => {
                      const newConditions = [...(data.whereConditions || [])];
                      newConditions[index] = {
                        ...condition,
                        field: e.target.value,
                      };
                      setNodes((nodes) =>
                        nodes.map((node) =>
                          node.id === id
                            ? {
                                ...node,
                                data: {
                                  ...node.data,
                                  whereConditions: newConditions,
                                },
                              }
                            : node
                        )
                      );
                    }}
                    className="flex-1 h-5 px-1 border rounded bg-background/50"
                  />
                  <select
                    value={condition.operator || "="}
                    onChange={(e) => {
                      const newConditions = [...(data.whereConditions || [])];
                      newConditions[index] = {
                        ...condition,
                        operator: e.target.value,
                      };
                      setNodes((nodes) =>
                        nodes.map((node) =>
                          node.id === id
                            ? {
                                ...node,
                                data: {
                                  ...node.data,
                                  whereConditions: newConditions,
                                },
                              }
                            : node
                        )
                      );
                    }}
                    className="w-12 h-5 px-1 border rounded bg-background/50"
                  >
                    <option value="=">=</option>
                    <option value="!=">!=</option>
                    <option value=">">&gt;</option>
                    <option value="<">&lt;</option>
                    <option value=">=">&gt;=</option>
                    <option value="<=">&lt;=</option>
                    <option value="LIKE">LIKE</option>
                  </select>
                  <input
                    type="text"
                    placeholder="value"
                    value={condition.value || ""}
                    onChange={(e) => {
                      const newConditions = [...(data.whereConditions || [])];
                      newConditions[index] = {
                        ...condition,
                        value: e.target.value,
                      };
                      setNodes((nodes) =>
                        nodes.map((node) =>
                          node.id === id
                            ? {
                                ...node,
                                data: {
                                  ...node.data,
                                  whereConditions: newConditions,
                                },
                              }
                            : node
                        )
                      );
                    }}
                    className="flex-1 h-5 px-1 border rounded bg-background/50"
                  />
                  <button
                    onClick={() => {
                      const newConditions = (data.whereConditions || []).filter(
                        (_, i) => i !== index
                      );
                      setNodes((nodes) =>
                        nodes.map((node) =>
                          node.id === id
                            ? {
                                ...node,
                                data: {
                                  ...node.data,
                                  whereConditions: newConditions,
                                },
                              }
                            : node
                        )
                      );
                    }}
                    className="w-5 h-5 text-red-400 hover:text-red-300"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <button
              onClick={() => {
                const newCondition = {
                  field: "",
                  operator: "=",
                  value: "",
                  logic: "AND",
                };
                const newConditions = [
                  ...(data.whereConditions || []),
                  newCondition,
                ];
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? {
                          ...node,
                          data: {
                            ...node.data,
                            whereConditions: newConditions,
                          },
                        }
                      : node
                  )
                );
              }}
              className="w-full h-5 text-xs text-blue-400 hover:text-blue-300 border border-dashed border-blue-400/30 rounded"
            >
              + Add Condition
            </button>
          </div>
        </div>
      )}

      {/* NotifyToast Configuration */}
      {data.label === "notify.toast" && (
        <div className="mt-2 w-full space-y-3">
          {/* Message Input */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">
              Message (Required):
            </div>
            <textarea
              placeholder="{{context.formData.name}} has been saved successfully!"
              value={data.message || ""}
              onChange={(e) => {
                const value = e.target.value;
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? {
                          ...node,
                          data: { ...node.data, message: value },
                        }
                      : node
                  )
                );
              }}
              className="w-full h-16 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none"
              maxLength={500}
            />
            <div className="text-xs text-gray-400">
              Use {`{{context.variable}}`} for dynamic content
            </div>
          </div>

          {/* Title Input */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">
              Title (Optional):
            </div>
            <input
              type="text"
              placeholder="Success"
              value={data.title || ""}
              onChange={(e) => {
                const value = e.target.value;
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? {
                          ...node,
                          data: { ...node.data, title: value },
                        }
                      : node
                  )
                );
              }}
              className="w-full h-6 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
              maxLength={100}
            />
          </div>

          {/* Variant Selection */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Type:</div>
            <select
              value={data.variant || "default"}
              onChange={(e) => {
                const value = e.target.value;
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? {
                          ...node,
                          data: { ...node.data, variant: value },
                        }
                      : node
                  )
                );
              }}
              className="w-full h-6 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="default">Default (Info)</option>
              <option value="success">Success (Green)</option>
              <option value="destructive">Error (Red)</option>
            </select>
          </div>

          {/* Duration Setting */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Duration (ms):</div>
            <select
              value={data.duration || 5000}
              onChange={(e) => {
                const value = parseInt(e.target.value);
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? {
                          ...node,
                          data: { ...node.data, duration: value },
                        }
                      : node
                  )
                );
              }}
              className="w-full h-6 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value={2000}>2 seconds</option>
              <option value={3000}>3 seconds</option>
              <option value={5000}>5 seconds (default)</option>
              <option value={7000}>7 seconds</option>
              <option value={10000}>10 seconds</option>
              <option value={15000}>15 seconds</option>
            </select>
          </div>

          {/* Context Variables Help */}
          <div className="p-2 bg-blue-50 dark:bg-blue-900/20 rounded text-xs">
            <div className="font-medium text-blue-700 dark:text-blue-300 mb-1">
              Available Context Variables:
            </div>
            <div className="text-blue-600 dark:text-blue-400 space-y-1">
              <div>
                • {`{{context.formData.fieldName}}`} - Form field values
              </div>
              <div>• {`{{context.recordId}}`} - Database record ID</div>
              <div>• {`{{context.userName}}`} - Current user name</div>
              <div>• {`{{context.timestamp}}`} - Current timestamp</div>
            </div>
          </div>
        </div>
      )}

      {/* Match Configuration */}
      {data.label === "match" && (
        <div className="mt-2 w-full space-y-3">
          {/* Left Value Input */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Compare This:</div>
            <input
              type="text"
              placeholder="{{context.formData.status}}"
              value={data.leftValue || ""}
              onChange={(e) => updateNodeData("leftValue", e.target.value)}
              className="w-full h-8 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <div className="text-xs text-gray-400">
              Use {`{{context.variable}}`} for dynamic values
            </div>
          </div>

          {/* Comparison Type Selection */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">
              Comparison Type:
            </div>
            <select
              value={data.comparisonType || "text"}
              onChange={(e) => {
                updateNodeData("comparisonType", e.target.value);
                // Reset operator when type changes
                updateNodeData("operator", getDefaultOperator(e.target.value));
              }}
              className="w-full h-8 px-2 text-xs border rounded bg-background/50"
            >
              <option value="text">Text Comparison</option>
              <option value="number">Number Comparison</option>
              <option value="date">Date Comparison</option>
              <option value="list">List/Array Comparison</option>
            </select>
          </div>

          {/* Operator Selection */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Operator:</div>
            <select
              value={
                data.operator ||
                getDefaultOperator(data.comparisonType || "text")
              }
              onChange={(e) => updateNodeData("operator", e.target.value)}
              className="w-full h-8 px-2 text-xs border rounded bg-background/50"
            >
              {getOperatorOptions(data.comparisonType || "text").map(
                (option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                )
              )}
            </select>
          </div>

          {/* Right Value Input */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">With This:</div>
            <input
              type="text"
              placeholder={getRightValuePlaceholder(
                data.comparisonType || "text",
                data.operator || "equals"
              )}
              value={data.rightValue || ""}
              onChange={(e) => updateNodeData("rightValue", e.target.value)}
              className="w-full h-8 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <div className="text-xs text-gray-400">
              {getRightValueHint(
                data.comparisonType || "text",
                data.operator || "equals"
              )}
            </div>
          </div>

          {/* Options */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Options:</div>
            <div className="space-y-1">
              <label className="flex items-center space-x-2 text-xs">
                <input
                  type="checkbox"
                  checked={data.options?.ignoreCase || false}
                  onChange={(e) =>
                    updateNodeData("options", {
                      ...data.options,
                      ignoreCase: e.target.checked,
                    })
                  }
                  className="w-3 h-3"
                />
                <span>Ignore case (treat "Active" same as "active")</span>
              </label>
              <label className="flex items-center space-x-2 text-xs">
                <input
                  type="checkbox"
                  checked={data.options?.trimSpaces || false}
                  onChange={(e) =>
                    updateNodeData("options", {
                      ...data.options,
                      trimSpaces: e.target.checked,
                    })
                  }
                  className="w-3 h-3"
                />
                <span>Trim spaces (ignore extra spaces)</span>
              </label>
            </div>
          </div>

          {/* Preview */}
          <div className="p-2 bg-gray-50 dark:bg-gray-800 rounded text-xs">
            <div className="font-medium text-gray-700 dark:text-gray-300 mb-1">
              Preview:
            </div>
            <div className="text-gray-600 dark:text-gray-400">
              "{data.leftValue || "value1"}"{" "}
              {getOperatorLabel(data.operator || "equals")} "
              {data.rightValue || "value2"}"
              {data.options?.ignoreCase && " (case insensitive)"}
              {data.options?.trimSpaces && " (trimmed)"}
            </div>
          </div>

          {/* Context Variables Help */}
          <div className="p-2 bg-blue-50 dark:bg-blue-900/20 rounded text-xs">
            <div className="font-medium text-blue-700 dark:text-blue-300 mb-1">
              Available Context Variables:
            </div>
            <div className="text-blue-600 dark:text-blue-400 space-y-1">
              <div>
                • {`{{context.formData.fieldName}}`} - Form field values
              </div>
              <div>• {`{{context.recordId}}`} - Database record ID</div>
              <div>• {`{{context.userName}}`} - Current user name</div>
              <div>• {`{{context.timestamp}}`} - Current timestamp</div>
            </div>
          </div>
        </div>
      )}

      {/* Page.Redirect Configuration */}
      {data.label === "page.redirect" && (
        <div className="mt-2 w-full space-y-3">
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Target Page:</div>
            <select
              value={data.targetPageId || ""}
              onChange={(e) => {
                const value = e.target.value;
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? { ...node, data: { ...node.data, targetPageId: value } }
                      : node
                  )
                );
              }}
              className="w-full h-6 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="">Select target page...</option>
              {pages.map((page) => (
                <option key={page.id} value={page.id}>
                  {page.name || `Page ${page.id}`}
                </option>
              ))}
            </select>
          </div>

          {/* URL Option */}
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">
              Or External URL:
            </div>
            <input
              type="text"
              placeholder="https://example.com"
              value={data.url || ""}
              onChange={(e) => {
                const value = e.target.value;
                setNodes((nodes) =>
                  nodes.map((node) =>
                    node.id === id
                      ? { ...node, data: { ...node.data, url: value } }
                      : node
                  )
                );
              }}
              className="w-full h-6 px-2 text-xs border rounded bg-background/50 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          {/* Options */}
          <div className="space-y-2">
            <label className="flex items-center space-x-2 text-xs">
              <input
                type="checkbox"
                checked={data.openInNewTab || false}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setNodes((nodes) =>
                    nodes.map((node) =>
                      node.id === id
                        ? {
                            ...node,
                            data: { ...node.data, openInNewTab: checked },
                          }
                        : node
                    )
                  );
                }}
                className="w-3 h-3"
              />
              <span>Open in new tab</span>
            </label>
          </div>

          {/* Preview */}
          <div className="p-2 bg-gray-50 dark:bg-gray-800 rounded text-xs">
            <div className="font-medium text-gray-700 dark:text-gray-300 mb-1">
              Preview:
            </div>
            <div className="text-gray-600 dark:text-gray-400">
              {data.targetPageId
                ? `Navigate to: ${
                    pages.find((p) => p.id === data.targetPageId)?.name ||
                    data.targetPageId
                  }`
                : data.url
                ? `Navigate to: ${data.url}`
                : "No target selected"}
              {data.openInNewTab && " (new tab)"}
            </div>
          </div>
        </div>
      )}

      {/* Ports */}
      <Handle
        type="target"
        position={Position.Left}
        id="input"
        className="!w-3 !h-3 !border-2 !border-white !bg-gray-500 !rounded-full"
        style={{ left: "-6px", top: "50%", transform: "translateY(-50%)" }}
      />
      <Handle
        type="source"
        position={Position.Right}
        id="next"
        className="!w-3 !h-3 !border-2 !border-white !bg-indigo-500 !rounded-full"
        style={{ right: "-6px", top: "50%", transform: "translateY(-50%)" }}
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="onError"
        className="!w-3 !h-3 !border-2 !border-white !bg-red-500 !rounded-full"
        style={{ bottom: "-6px", left: "50%", transform: "translateX(-50%)" }}
      />
    </div>
  );
};

// Helper functions for match configuration
const getDefaultOperator = (comparisonType: string): string => {
  switch (comparisonType) {
    case "text":
      return "equals";
    case "number":
      return "equals";
    case "date":
      return "equals";
    case "list":
      return "includes";
    default:
      return "equals";
  }
};

const getOperatorOptions = (comparisonType: string) => {
  switch (comparisonType) {
    case "text":
      return [
        { value: "equals", label: "equals exactly" },
        { value: "not_equals", label: "does not equal" },
        { value: "contains", label: "contains" },
        { value: "not_contains", label: "does not contain" },
        { value: "starts_with", label: "starts with" },
        { value: "ends_with", label: "ends with" },
        { value: "is_empty", label: "is empty" },
        { value: "is_not_empty", label: "is not empty" },
        { value: "matches_pattern", label: "matches pattern (regex)" },
      ];
    case "number":
      return [
        { value: "equals", label: "equals" },
        { value: "not_equals", label: "does not equal" },
        { value: "greater_than", label: "is greater than" },
        { value: "less_than", label: "is less than" },
        { value: "at_least", label: "is at least" },
        { value: "at_most", label: "is at most" },
        { value: "between", label: "is between" },
        { value: "is_number", label: "is a number" },
        { value: "is_not_number", label: "is not a number" },
      ];
    case "date":
      return [
        { value: "equals", label: "is exactly" },
        { value: "not_equals", label: "is not" },
        { value: "is_after", label: "is after" },
        { value: "is_before", label: "is before" },
        { value: "is_today", label: "is today" },
        { value: "is_this_week", label: "is this week" },
        { value: "is_this_month", label: "is this month" },
        { value: "is_within_last_days", label: "is within last X days" },
        { value: "is_within_next_days", label: "is within next X days" },
      ];
    case "list":
      return [
        { value: "includes", label: "includes" },
        { value: "not_includes", label: "does not include" },
        { value: "includes_any_of", label: "includes any of" },
        { value: "includes_all_of", label: "includes all of" },
        { value: "includes_none_of", label: "includes none of" },
        { value: "has_length", label: "has length" },
        { value: "has_length_greater_than", label: "has length greater than" },
        { value: "has_length_less_than", label: "has length less than" },
        { value: "is_empty", label: "is empty" },
        { value: "is_not_empty", label: "is not empty" },
      ];
    default:
      return [{ value: "equals", label: "equals" }];
  }
};

const getRightValuePlaceholder = (
  comparisonType: string,
  operator: string
): string => {
  switch (comparisonType) {
    case "text":
      if (operator === "matches_pattern") return "^[A-Z]+$";
      if (operator === "is_empty" || operator === "is_not_empty")
        return "(no value needed)";
      return "active";
    case "number":
      if (operator === "between") return "10,20";
      if (operator === "is_number" || operator === "is_not_number")
        return "(no value needed)";
      return "18";
    case "date":
      if (
        operator === "is_today" ||
        operator === "is_this_week" ||
        operator === "is_this_month"
      )
        return "(no value needed)";
      if (
        operator === "is_within_last_days" ||
        operator === "is_within_next_days"
      )
        return "30";
      return "2024-01-01";
    case "list":
      if (operator === "includes" || operator === "not_includes")
        return "premium";
      if (
        operator === "has_length" ||
        operator === "has_length_greater_than" ||
        operator === "has_length_less_than"
      )
        return "3";
      if (operator === "is_empty" || operator === "is_not_empty")
        return "(no value needed)";
      return '["option1", "option2"]';
    default:
      return "value";
  }
};

const getRightValueHint = (
  comparisonType: string,
  operator: string
): string => {
  switch (comparisonType) {
    case "text":
      if (operator === "matches_pattern")
        return "Enter a regular expression pattern";
      if (operator === "is_empty" || operator === "is_not_empty")
        return "No value needed for this operator";
      return "Enter text to compare against";
    case "number":
      if (operator === "between") return "Enter min,max format (e.g., 10,20)";
      if (operator === "is_number" || operator === "is_not_number")
        return "No value needed for this operator";
      return "Enter a number";
    case "date":
      if (
        operator === "is_today" ||
        operator === "is_this_week" ||
        operator === "is_this_month"
      )
        return "No value needed for this operator";
      if (
        operator === "is_within_last_days" ||
        operator === "is_within_next_days"
      )
        return "Enter number of days";
      return "Enter date in YYYY-MM-DD format";
    case "list":
      if (operator === "includes" || operator === "not_includes")
        return "Enter single value to check";
      if (
        operator === "has_length" ||
        operator === "has_length_greater_than" ||
        operator === "has_length_less_than"
      )
        return "Enter expected length";
      if (operator === "is_empty" || operator === "is_not_empty")
        return "No value needed for this operator";
      return "Enter JSON array or comma-separated values";
    default:
      return "Enter value to compare";
  }
};

const getOperatorLabel = (operator: string): string => {
  const allOptions = [
    ...getOperatorOptions("text"),
    ...getOperatorOptions("number"),
    ...getOperatorOptions("date"),
    ...getOperatorOptions("list"),
  ];
  const option = allOptions.find((opt) => opt.value === operator);
  return option ? option.label : operator;
};

export default WorkflowNode;
