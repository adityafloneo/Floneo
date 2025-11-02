const express = require("express");
const { PrismaClient } = require("@prisma/client");
const { authenticateToken } = require("../middleware/auth");
const DOMPurify = require("isomorphic-dompurify");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { SafeQueryBuilder, DatabaseUtils } = require("../utils/database");
const { SecurityValidator } = require("../utils/security");

const router = express.Router();
const prisma = new PrismaClient();

// Initialize utility classes
const dbUtils = new DatabaseUtils(prisma);
const securityValidator = new SecurityValidator();

// SQL injection prevention - sanitize table/column names
const sanitizeIdentifier = (identifier) => {
  if (!identifier || typeof identifier !== "string") {
    throw new Error("Invalid identifier");
  }

  // Remove special characters, keep only alphanumeric and underscore
  const sanitized = identifier.replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase();

  // Ensure it doesn't start with a number
  if (/^[0-9]/.test(sanitized)) {
    return `field_${sanitized}`;
  }

  // Check against SQL reserved words
  const reservedWords = [
    "select",
    "insert",
    "update",
    "delete",
    "drop",
    "create",
    "alter",
    "table",
    "database",
    "schema",
    "user",
    "password",
    "admin",
    "system",
    "root",
    "where",
    "from",
    "join",
    "union",
    "order",
    "group",
    "having",
  ];

  if (reservedWords.includes(sanitized)) {
    return `${sanitized}_field`;
  }

  return sanitized;
};

// Generate app-specific table name with prefix
const generateTableName = (appId, baseName) => {
  const sanitizedName = sanitizeIdentifier(baseName);
  return `app_${appId}_${sanitizedName}`;
};

// Map form field types to PostgreSQL types
const mapFieldTypeToSQL = (fieldType, inputType = "text") => {
  // Normalize field type to uppercase for consistent mapping
  const normalizedType = fieldType.toUpperCase();

  const typeMap = {
    // Text inputs
    INPUT: {
      email: "VARCHAR(255)",
      password: "VARCHAR(255)",
      number: "DECIMAL(10,2)",
      tel: "VARCHAR(20)",
      url: "TEXT",
      date: "DATE",
      "datetime-local": "TIMESTAMP",
      time: "TIME",
      text: "TEXT",
    },
    TEXTFIELD: "TEXT",
    TEXT_FIELD: "TEXT",
    TEXTAREA: "TEXT",
    TEXT_AREA: "TEXT",

    // Selection inputs
    SELECT: "VARCHAR(255)",
    DROPDOWN: "VARCHAR(255)",
    RADIO: "VARCHAR(255)",

    // Boolean inputs
    CHECKBOX: "BOOLEAN",
    TOGGLE: "BOOLEAN",

    // Date/Time inputs
    DATE: "DATE",
    TIME: "TIME",
    DATETIME: "TIMESTAMP",

    // File inputs (store file URL/path)
    FILE: "TEXT",
    ADDFILE: "TEXT",
    UPLOAD: "TEXT",
    FILE_UPLOAD: "TEXT",

    // Media elements (store src URL)
    IMAGE: "TEXT",
    VIDEO: "TEXT",
    AUDIO: "TEXT",
    MEDIA: "TEXT",

    // Other inputs
    BUTTON: "TEXT", // Store button text/label
    SLIDER: "DECIMAL(10,2)",
    RANGE: "DECIMAL(10,2)",
    NUMBER: "DECIMAL(10,2)",
  };

  // Handle INPUT type with specific inputType
  if (normalizedType === "INPUT" && typeMap.INPUT[inputType]) {
    return typeMap.INPUT[inputType];
  }

  // Return mapped type or default to TEXT
  return typeMap[normalizedType] || "TEXT";
};

// Check if table already exists
const tableExists = async (tableName) => {
  try {
    const result = await prisma.$queryRaw`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = ${tableName}
      );
    `;
    return result[0].exists;
  } catch (error) {
    console.error("Error checking table existence:", error);
    return false;
  }
};

// IsFilled block handler
const executeIsFilled = async (node, context, appId) => {
  try {
    console.log("🔍 [IS-FILLED] Starting validation for app:", appId);

    // Get element IDs to check from node configuration (support both single and multiple)
    const elementIds =
      node.data.selectedElementIds ||
      (node.data.selectedElementId ? [node.data.selectedElementId] : []);

    if (!elementIds || elementIds.length === 0) {
      throw new Error("No form elements selected for validation");
    }

    console.log("🔍 [IS-FILLED] Checking elements:", elementIds);
    console.log("🔍 [IS-FILLED] Node data:", {
      showToastOnFail: node.data.showToastOnFail,
      failureMessage: node.data.failureMessage,
    });

    // Get canvas data for this app
    const canvas = await prisma.canvas.findUnique({
      where: { appId: parseInt(appId) },
    });

    if (!canvas || !canvas.canvasState) {
      throw new Error("Canvas not found for this app");
    }

    // Parse canvas state to get elements
    const canvasState = JSON.parse(canvas.canvasState);
    const allElements = [];

    // Extract elements from all pages
    if (canvasState.pages) {
      canvasState.pages.forEach((page) => {
        if (page.elements) {
          allElements.push(...page.elements);
        }
      });
    }

    console.log("📋 [IS-FILLED] Found canvas elements:", allElements.length);

    // Get form data from context (passed from frontend)
    const formData = context.formData || {};

    const validationResults = [];
    let allFilled = true;
    let anyFilled = false;

    // Check each selected element
    for (const elementId of elementIds) {
      // Find the specific element to validate in canvas state
      const targetElement = allElements.find(
        (element) => element.id === elementId
      );

      if (!targetElement) {
        console.warn(`⚠️ [IS-FILLED] Element with ID ${elementId} not found`);
        validationResults.push({
          elementId,
          isFilled: false,
          error: `Element ${elementId} not found`,
        });
        allFilled = false;
        continue;
      }

      const elementValue =
        formData[elementId] ||
        context[elementId] ||
        context[targetElement.properties?.name] ||
        targetElement.properties?.value ||
        "";

      // Perform validation based on element type
      let isFilled = false;

      switch (targetElement.type) {
        case "INPUT":
        case "textfield":
        case "TEXT_FIELD":
          // For input fields, check if value is not empty after trimming
          isFilled = String(elementValue).trim().length > 0;
          break;

        case "TEXTAREA":
        case "textarea":
        case "TEXT_AREA":
          // For textareas, check if value is not empty after trimming
          isFilled = String(elementValue).trim().length > 0;
          break;

        case "SELECT":
        case "dropdown":
        case "DROPDOWN":
          // For select fields, check if a value is selected (not empty or default)
          isFilled =
            elementValue && elementValue !== "" && elementValue !== "default";
          break;

        case "CHECKBOX":
        case "checkbox":
          // For checkboxes, check if it's checked (true value)
          isFilled = Boolean(elementValue) === true;
          break;

        case "RADIO":
        case "radiobutton":
        case "RADIO_BUTTON":
          // For radio buttons, check if a value is selected
          isFilled = elementValue && elementValue !== "";
          break;

        case "FILE":
        case "file":
          // For file inputs, check if a file is selected
          isFilled =
            elementValue &&
            ((typeof elementValue === "string" && elementValue.length > 0) ||
              (typeof elementValue === "object" && elementValue.name));
          break;

        case "phonefield":
        case "PHONE_FIELD":
        case "datepicker":
        case "DATE_PICKER":
          // For phone and date fields, check if value is not empty
          isFilled = String(elementValue).trim().length > 0;
          break;

        default:
          // For unknown types, treat as text input
          isFilled = String(elementValue).trim().length > 0;
      }

      validationResults.push({
        elementId,
        elementType: targetElement.type,
        isFilled,
        elementValue: elementValue ? "***" : null, // Hide actual value for security
      });

      if (!isFilled) {
        allFilled = false;
      }
      if (isFilled) {
        anyFilled = true;
      }

      console.log("🔍 [IS-FILLED] Element validation:", {
        elementId,
        elementType: targetElement.type,
        isFilled,
      });
    }

    console.log("✅ [IS-FILLED] Validation completed:", {
      totalElements: elementIds.length,
      allFilled,
      anyFilled,
      filledCount: validationResults.filter((r) => r.isFilled).length,
    });

    const filledCount = validationResults.filter((r) => r.isFilled).length;
    const message = `${filledCount}/${elementIds.length} elements are filled`;

    console.log("✅ [IS-FILLED] Validation completed:", {
      totalElements: elementIds.length,
      allFilled,
      anyFilled,
      filledCount,
    });

    // Build response
    const response = {
      success: true,
      isFilled: allFilled, // For backward compatibility, use allFilled as main result
      allFilled, // All elements are filled
      anyFilled, // At least one element is filled
      validationResults, // Detailed results for each element
      elementCount: elementIds.length,
      filledCount,
      message,
      context: {
        ...context,
        isFilledResult: {
          allFilled,
          anyFilled,
          filledCount,
          elementCount: elementIds.length,
          validationResults,
        },
      },
    };

    // If validation failed and showToastOnFail is enabled, add toast to response
    if (!allFilled && node.data.showToastOnFail) {
      const failureMessage =
        node.data.failureMessage ||
        `Please fill all required fields. ${filledCount}/${elementIds.length} fields are filled.`;

      console.log("🔔 [IS-FILLED] Adding failure toast:", failureMessage);

      response.type = "toast";
      response.toast = {
        message: failureMessage,
        title: node.data.failureTitle || "Validation Failed",
        variant: "destructive",
        duration: 5000,
      };
    }

    return response;
  } catch (error) {
    console.error("❌ [IS-FILLED] Validation error:", error.message);
    return {
      success: false,
      isFilled: false,
      allFilled: false,
      anyFilled: false,
      error: error.message,
      context: {
        ...context,
        isFilledError: error.message,
      },
    };
  }
};

// OnClick block handler
const executeOnClick = async (node, context, appId) => {
  try {
    console.log("🖱️ [ON-CLICK] Processing click event for app:", appId);

    const clickConfig = node.data || {};
    const { elementId, clickData } = context;

    console.log("🖱️ [ON-CLICK] Click configuration:", {
      targetElementId: clickConfig.targetElementId,
      elementId: elementId,
      clickData: clickData,
    });

    // Validate click event
    if (!elementId) {
      return {
        success: false,
        error: "No element ID provided in click event",
        context: context,
      };
    }

    // Check if this click is for the configured element (if specified)
    if (
      clickConfig.targetElementId &&
      clickConfig.targetElementId !== elementId
    ) {
      console.log("🖱️ [ON-CLICK] Click not for target element, skipping");
      return {
        success: false,
        error: "Click not for target element",
        context: context,
      };
    }

    console.log("✅ [ON-CLICK] Click event processed successfully");
    return {
      success: true,
      message: "Click event processed",
      context: {
        ...context,
        clickProcessed: true,
        clickElementId: elementId,
        clickTimestamp: new Date().toISOString(),
      },
    };
  } catch (error) {
    console.error("❌ [ON-CLICK] Error processing click:", error);
    return {
      success: false,
      error: error.message,
      context: context,
    };
  }
};

// OnPageLoad block handler
const executeOnPageLoad = async (node, context, appId) => {
  try {
    console.log("📄 [ON-PAGE-LOAD] Processing page load for app:", appId);

    const pageLoadConfig = node.data || {};
    const { pageId, loadData } = context;

    console.log("📄 [ON-PAGE-LOAD] Page load configuration:", {
      targetPageId: pageLoadConfig.targetPageId,
      pageId: pageId,
      loadData: loadData,
    });

    // Check if this is for the configured page (if specified)
    if (pageLoadConfig.targetPageId && pageLoadConfig.targetPageId !== pageId) {
      console.log("📄 [ON-PAGE-LOAD] Load not for target page, skipping");
      return {
        success: false,
        error: "Load not for target page",
        context: context,
      };
    }

    console.log("✅ [ON-PAGE-LOAD] Page load event processed successfully");
    return {
      success: true,
      message: "Page load event processed",
      context: {
        ...context,
        pageLoadProcessed: true,
        loadedPageId: pageId,
        loadTimestamp: new Date().toISOString(),
      },
    };
  } catch (error) {
    console.error("❌ [ON-PAGE-LOAD] Error processing page load:", error);
    return {
      success: false,
      error: error.message,
      context: context,
    };
  }
};

// OnSubmit block handler
const executeOnSubmit = async (node, context, appId) => {
  try {
    console.log("📝 [ON-SUBMIT] Processing form submission for app:", appId);

    // Get the form group ID from node configuration
    const formGroupId = node.data.selectedFormGroup;
    if (!formGroupId) {
      console.warn("⚠️ [ON-SUBMIT] No form group selected in OnSubmit block");
      return {
        success: false,
        error: "No form group selected",
        context: context,
      };
    }

    // Get form data from context (passed from frontend)
    const formData = context.formData || {};
    const triggerElement = context.triggerElement;

    console.log("📋 [ON-SUBMIT] Form submission details:", {
      formGroupId,
      formDataKeys: Object.keys(formData),
      triggerElementId: triggerElement?.id,
      contextKeys: Object.keys(context),
    });

    // Validate that we have form data
    if (Object.keys(formData).length === 0) {
      console.warn("⚠️ [ON-SUBMIT] No form data provided");
      return {
        success: false,
        error: "No form data provided",
        context: context,
      };
    }

    // Add form data to context for subsequent workflow blocks
    const updatedContext = {
      ...context,
      formSubmission: {
        formGroupId,
        formData,
        triggerElement,
        submittedAt: new Date().toISOString(),
      },
      // Also add individual form fields to context for easy access
      ...formData,
    };

    console.log("✅ [ON-SUBMIT] Form submission processed successfully:", {
      formGroupId,
      fieldsProcessed: Object.keys(formData).length,
      contextUpdated: true,
    });

    return {
      success: true,
      message: "Form submission processed",
      context: updatedContext,
    };
  } catch (error) {
    console.error("❌ [ON-SUBMIT] Form submission processing failed:", error);
    throw new Error(`Form submission failed: ${error.message}`);
  }
};

// DbCreate block handler
const executeDbCreate = async (node, context, appId, userId) => {
  const startTime = Date.now();

  try {
    console.log("🗄️ [DB-CREATE] Starting table creation for app:", appId);

    // Validate app access
    const hasAccess = await securityValidator.validateAppAccess(
      appId,
      userId,
      prisma
    );
    if (!hasAccess) {
      throw new Error("Access denied to this app");
    }

    // Rate limiting check
    if (!securityValidator.checkRateLimit(userId, "db.create")) {
      throw new Error("Rate limit exceeded. Please try again later.");
    }

    // Get canvas state for this app to extract form fields
    const canvas = await prisma.canvas.findUnique({
      where: { appId: parseInt(appId) },
    });

    if (!canvas || !canvas.canvasState) {
      throw new Error("Canvas not found for this app");
    }

    // Parse canvas state to get elements
    const canvasState = JSON.parse(canvas.canvasState);
    const allElements = [];

    // Extract elements from all pages
    if (canvasState.pages) {
      canvasState.pages.forEach((page) => {
        if (page.elements) {
          allElements.push(...page.elements);
        }
      });
    }

    // Extract all saveable elements from canvas
    // This includes form inputs, media elements, and other interactive elements
    const formElements = allElements.filter((element) => {
      const saveableTypes = [
        // Text inputs (lowercase and uppercase variants)
        "textfield",
        "textarea",
        "input",
        "TEXT_FIELD",
        "TEXT_AREA",
        "INPUT",

        // Selection inputs
        "select",
        "dropdown",
        "radio",
        "SELECT",
        "DROPDOWN",
        "RADIO",

        // Boolean inputs
        "checkbox",
        "toggle",
        "CHECKBOX",
        "TOGGLE",

        // Date/Time inputs
        "date",
        "time",
        "datetime",
        "DATE",
        "TIME",
        "DATETIME",

        // File inputs
        "file",
        "addfile",
        "upload",
        "file_upload",
        "FILE",
        "ADDFILE",
        "UPLOAD",
        "FILE_UPLOAD",

        // Media elements (save src URLs)
        "image",
        "video",
        "audio",
        "media",
        "IMAGE",
        "VIDEO",
        "AUDIO",
        "MEDIA",

        // Other inputs
        "button",
        "BUTTON", // Save button text/label
        "slider",
        "range",
        "number", // Save numeric values
        "SLIDER",
        "RANGE",
        "NUMBER",
      ];

      return saveableTypes.includes(element.type);
    });

    if (formElements.length === 0) {
      throw new Error(
        "No saveable elements found on canvas to create table from"
      );
    }

    console.log("📋 [DB-CREATE] Found saveable elements:", formElements.length);

    // Generate secure table name (use node configuration or default)
    const baseName = node.data.tableName || "form_data";
    const tableName = `app_${appId}_${baseName}`;

    // Validate table name for security
    securityValidator.validateTableName(tableName, appId);

    // Check if table already exists
    const exists = await dbUtils.tableExists(tableName);
    let tableCreated = false;
    let columnMap = new Map();

    if (!exists) {
      // Table doesn't exist, create it
      tableCreated = true;

      // Build column definitions for new table
      const columns = ["id SERIAL PRIMARY KEY"];

      formElements.forEach((element) => {
        const columnName = sanitizeIdentifier(
          element.properties?.label || element.id
        );

        // Validate column name for security
        securityValidator.validateColumnName(columnName);

        const sqlType = mapFieldTypeToSQL(
          element.type,
          element.properties?.inputType
        );

        // Avoid duplicate column names
        let finalColumnName = columnName;
        let counter = 1;
        while (columnMap.has(finalColumnName)) {
          finalColumnName = `${columnName}_${counter}`;
          counter++;
        }

        columnMap.set(finalColumnName, {
          elementId: element.id,
          type: sqlType,
          required: element.properties?.required || false,
          originalName: element.properties?.label || element.id,
        });

        const notNull = element.properties?.required ? " NOT NULL" : "";
        columns.push(`"${finalColumnName}" ${sqlType}${notNull}`);
      });

      // Add metadata columns
      columns.push("created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
      columns.push("updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
      columns.push(`app_id INTEGER NOT NULL DEFAULT ${appId}`);

      // Create the table
      const createTableSQL = `CREATE TABLE "${tableName}" (${columns.join(
        ", "
      )})`;

      console.log("🔨 [DB-CREATE] Creating table with SQL:", createTableSQL);

      await prisma.$executeRawUnsafe(createTableSQL);

      // Create index for app_id for better performance
      await prisma.$executeRawUnsafe(
        `CREATE INDEX idx_${tableName}_app_id ON "${tableName}" (app_id)`
      );

      // Register table in the table registry
      const columnDefinitions = Array.from(columnMap.entries()).map(
        ([name, info]) => ({
          name,
          type: info.type,
          required: info.required,
          elementId: info.elementId,
          originalName: info.originalName,
        })
      );

      await prisma.userTable.create({
        data: {
          appId: parseInt(appId),
          tableName,
          columns: JSON.stringify(columnDefinitions),
        },
      });
    } else {
      console.log("📋 [DB-CREATE] Table already exists, will insert data");
    }

    // INSERT FORM DATA INTO TABLE (NEW LOGIC)
    console.log("💾 [DB-CREATE] Inserting form data into table:", tableName);

    // Get form data from context
    const formData = context.formData || {};
    console.log("📋 [DB-CREATE] Form data to insert:", Object.keys(formData));

    if (Object.keys(formData).length === 0) {
      throw new Error("No form data provided for database insertion");
    }

    // Get table schema to map form data to columns
    let tableSchema;
    if (tableCreated) {
      // Use the columnMap we just created
      tableSchema = columnMap;
    } else {
      // Get existing table schema from registry
      const existingTable = await prisma.userTable.findFirst({
        where: { tableName, appId: parseInt(appId) },
      });

      if (!existingTable) {
        throw new Error(
          `Table '${tableName}' exists but not found in registry`
        );
      }

      const existingColumns = JSON.parse(existingTable.columns);
      tableSchema = new Map();
      existingColumns.forEach((col) => {
        tableSchema.set(col.name, {
          elementId: col.elementId,
          type: col.type,
          originalName: col.originalName,
        });
      });
    }

    // Build INSERT statement
    const insertColumns = [];
    const insertValues = [];
    const insertParams = [];
    let paramIndex = 1;

    // Map form data to table columns
    for (const [columnName, columnInfo] of tableSchema) {
      // Skip auto-generated columns
      if (
        columnName === "id" ||
        columnName === "created_at" ||
        columnName === "updated_at" ||
        columnName === "app_id"
      ) {
        continue;
      }

      // Find form data for this column
      const formValue =
        formData[columnInfo.elementId] ||
        formData[columnInfo.originalName] ||
        null;

      insertColumns.push(`"${columnName}"`);
      insertValues.push(`$${paramIndex}`);
      insertParams.push(formValue);
      paramIndex++;
    }

    // Add app_id
    insertColumns.push('"app_id"');
    insertValues.push(`$${paramIndex}`);
    insertParams.push(parseInt(appId));

    const insertSQL = `INSERT INTO "${tableName}" (${insertColumns.join(
      ", "
    )}) VALUES (${insertValues.join(", ")}) RETURNING id`;

    console.log("💾 [DB-CREATE] Insert SQL:", insertSQL);
    console.log("💾 [DB-CREATE] Insert params:", insertParams);

    const insertResult = await prisma.$queryRawUnsafe(
      insertSQL,
      ...insertParams
    );
    const insertedId = insertResult[0]?.id;

    console.log(
      "✅ [DB-CREATE] Data inserted successfully, record ID:",
      insertedId
    );

    // Record performance metrics
    const executionTime = Date.now() - startTime;
    await dbUtils.recordQueryPerformance(
      appId,
      tableName,
      tableCreated ? "create" : "insert",
      executionTime,
      1 // One record inserted
    );

    console.log("✅ [DB-CREATE] Operation completed successfully:", tableName);

    return {
      success: true,
      tableName,
      recordId: insertedId,
      tableCreated,
      columnsInserted: insertColumns.length - 1, // Exclude app_id
      message: tableCreated
        ? `Table '${tableName}' created and data inserted (ID: ${insertedId})`
        : `Data inserted into '${tableName}' (ID: ${insertedId})`,
      executionTime,
      context: {
        ...context,
        recordId: insertedId,
        tableName: tableName,
        dbCreateResult: {
          tableName,
          recordId: insertedId,
          tableCreated,
          executionTime,
        },
      },
    };
  } catch (error) {
    console.error("❌ [DB-CREATE] Error:", error.message);

    // Record failed performance metrics
    const executionTime = Date.now() - startTime;
    await dbUtils
      .recordQueryPerformance(appId, "unknown", "create", executionTime, 0)
      .catch(() => {}); // Ignore errors in error logging

    throw new Error(`Database table creation failed: ${error.message}`);
  }
};

// DbFind block handler
const executeDbFind = async (node, context, appId, userId) => {
  const startTime = Date.now();

  try {
    console.log("🔍 [DB-FIND] Starting query execution for app:", appId);

    // Validate app access
    const hasAccess = await securityValidator.validateAppAccess(
      appId,
      userId,
      prisma
    );
    if (!hasAccess) {
      throw new Error("Access denied to this app");
    }

    // Rate limiting check
    if (!securityValidator.checkRateLimit(userId, "db.find")) {
      throw new Error("Rate limit exceeded. Please try again later.");
    }

    // Extract configuration from node data
    const {
      tableName,
      conditions = [],
      orderBy = [],
      limit = 100,
      offset = 0,
      columns = ["*"],
    } = node.data;

    if (!tableName) {
      throw new Error("Table name is required for DbFind operation");
    }

    // Validate table name for security
    securityValidator.validateTableName(tableName, appId);

    // Check if table exists
    const tableExists = await dbUtils.tableExists(tableName);
    if (!tableExists) {
      throw new Error(`Table '${tableName}' does not exist`);
    }

    // Get table schema for validation
    const tableSchema = await dbUtils.discoverTableSchema(tableName);
    if (!tableSchema || tableSchema.length === 0) {
      throw new Error(`Unable to discover schema for table '${tableName}'`);
    }

    // Validate conditions
    securityValidator.validateConditions(conditions);

    // Validate pagination
    securityValidator.validatePagination(limit, offset);

    // Build query using SafeQueryBuilder
    const queryBuilder = new SafeQueryBuilder();

    // Add WHERE conditions
    for (const condition of conditions) {
      const { field, operator, value, logic = "AND" } = condition;

      // Substitute context variables in value
      const substitutedValue = substituteContextVariables(value, context);

      queryBuilder.addWhere(field, operator, substitutedValue, logic);
    }

    // Add ORDER BY clauses
    for (const order of orderBy) {
      const { field, direction = "ASC" } = order;
      queryBuilder.addOrderBy(field, direction);
    }

    // Set pagination
    queryBuilder.setLimit(limit);
    queryBuilder.setOffset(offset);

    // Build and execute query
    const { query, params } = queryBuilder.buildSelectQuery(tableName, columns);

    console.log("🔍 [DB-FIND] Executing query:", query);
    console.log("🔍 [DB-FIND] Query params:", params);

    const results = await prisma.$queryRawUnsafe(query, ...params);

    // Record performance metrics
    const executionTime = Date.now() - startTime;
    await dbUtils.recordQueryPerformance(
      appId,
      tableName,
      "find",
      executionTime,
      results.length
    );

    console.log(
      `✅ [DB-FIND] Query executed successfully. Found ${results.length} rows in ${executionTime}ms`
    );

    return {
      success: true,
      data: results,
      count: results.length,
      tableName,
      query: {
        conditions,
        orderBy,
        limit,
        offset,
      },
      executionTime,
      hasMore: results.length === limit, // Indicates if there might be more results
      context: {
        ...context,
        dbFindResults: results,
        dbFindCount: results.length,
      },
    };
  } catch (error) {
    console.error("❌ [DB-FIND] Error:", error.message);

    // Record failed performance metrics
    const executionTime = Date.now() - startTime;
    await dbUtils
      .recordQueryPerformance(
        appId,
        node.data.tableName || "unknown",
        "find",
        executionTime,
        0
      )
      .catch(() => {}); // Ignore errors in error logging

    throw new Error(`Database query failed: ${error.message}`);
  }
};

// DbUpdate block handler
const executeDbUpdate = async (node, context, appId, userId) => {
  const startTime = Date.now();

  try {
    console.log("🔄 [DB-UPDATE] Starting update execution for app:", appId);

    // Validate app access
    const hasAccess = await securityValidator.validateAppAccess(
      appId,
      userId,
      prisma
    );
    if (!hasAccess) {
      throw new Error("Access denied to this app");
    }

    // Rate limiting check
    if (!securityValidator.checkRateLimit(userId, "db.update")) {
      throw new Error("Rate limit exceeded. Please try again later.");
    }

    // Extract configuration from node data
    const {
      tableName,
      updateData = {},
      whereConditions = [],
      returnUpdatedRecords = true,
    } = node.data;

    if (!tableName) {
      throw new Error("Table name is required for DbUpdate operation");
    }

    if (!updateData || Object.keys(updateData).length === 0) {
      throw new Error("No update data provided");
    }

    if (!whereConditions || whereConditions.length === 0) {
      throw new Error(
        "WHERE conditions are required for UPDATE operations (safety requirement)"
      );
    }

    // Validate table name for security
    securityValidator.validateTableName(tableName, appId);

    // Check if table exists
    const tableExists = await dbUtils.tableExists(tableName);
    if (!tableExists) {
      throw new Error(`Table '${tableName}' does not exist`);
    }

    // Get table schema for validation
    const tableSchema = await dbUtils.discoverTableSchema(tableName);
    if (!tableSchema || tableSchema.length === 0) {
      throw new Error(`Unable to discover schema for table '${tableName}'`);
    }

    // Validate WHERE conditions
    securityValidator.validateConditions(whereConditions);

    // Process update data with context substitution
    const processedUpdateData = {};
    for (const [column, value] of Object.entries(updateData)) {
      // Substitute context variables in value
      const substitutedValue = substituteContextVariables(value, context);
      processedUpdateData[column] = substitutedValue;
    }

    // Build safe UPDATE query using SafeQueryBuilder
    const queryBuilder = new SafeQueryBuilder();

    // Add WHERE conditions
    for (const condition of whereConditions) {
      const { field, operator, value, logic = "AND" } = condition;

      // Substitute context variables in value
      const substitutedValue = substituteContextVariables(value, context);

      queryBuilder.addWhere(field, operator, substitutedValue, logic);
    }

    // Build the update query
    const { query, params } = queryBuilder.buildUpdateQuery(
      tableName,
      processedUpdateData
    );

    console.log("🔄 [DB-UPDATE] Executing query:", query);
    console.log("🔄 [DB-UPDATE] Query params:", params);

    // Execute the update
    const result = await prisma.$queryRawUnsafe(query, ...params);

    const executionTime = Date.now() - startTime;
    const updatedCount = Array.isArray(result) ? result.length : 0;

    // Record performance metrics
    await dbUtils.recordQueryPerformance(
      appId,
      tableName,
      "update",
      executionTime,
      updatedCount
    );

    console.log(
      `✅ [DB-UPDATE] Update completed successfully. Updated ${updatedCount} rows in ${executionTime}ms`
    );

    return {
      success: true,
      data: returnUpdatedRecords ? result : null,
      updatedCount,
      tableName,
      query: {
        updateData: processedUpdateData,
        whereConditions,
      },
      executionTime,
      message: `Updated ${updatedCount} record(s) in table '${tableName}'`,
      context: {
        ...context,
        dbUpdateResult: {
          tableName,
          updatedCount,
          updatedRecords: result,
          executionTime,
        },
      },
    };
  } catch (error) {
    console.error("❌ [DB-UPDATE] Error:", error.message);

    // Record failed performance metrics
    const executionTime = Date.now() - startTime;
    await dbUtils
      .recordQueryPerformance(
        appId,
        node.data.tableName || "unknown",
        "update",
        executionTime,
        0
      )
      .catch(() => {}); // Ignore errors in error logging

    throw new Error(`Database update failed: ${error.message}`);
  }
};

// NotifyToast block handler
const executeNotifyToast = async (node, context, appId, userId) => {
  try {
    console.log(
      "🔔 [NOTIFY-TOAST] Processing toast notification for app:",
      appId
    );

    // Validate app access
    const hasAccess = await securityValidator.validateAppAccess(
      appId,
      userId,
      prisma
    );
    if (!hasAccess) {
      throw new Error("Access denied to this app");
    }

    // Extract configuration from node data
    const {
      message,
      title,
      variant = "default",
      duration = 5000,
      position = "bottom-right",
    } = node.data || {};

    // Validate required fields
    if (!message || typeof message !== "string" || message.trim() === "") {
      throw new Error("Toast message is required and cannot be empty");
    }

    // Validate variant
    const validVariants = ["default", "destructive", "success"];
    if (!validVariants.includes(variant)) {
      console.warn(
        `⚠️ [NOTIFY-TOAST] Invalid variant '${variant}', using 'default'`
      );
    }

    // Validate duration
    const numericDuration = parseInt(duration);
    if (
      isNaN(numericDuration) ||
      numericDuration < 1000 ||
      numericDuration > 30000
    ) {
      console.warn(
        `⚠️ [NOTIFY-TOAST] Invalid duration '${duration}', using 5000ms`
      );
    }

    // Substitute context variables in message and title
    const processedMessage = substituteContextVariables(message, context);
    const processedTitle = title
      ? substituteContextVariables(title, context)
      : undefined;

    // Validate processed message is not empty after substitution
    if (!processedMessage || processedMessage.trim() === "") {
      throw new Error(
        "Toast message is empty after context variable substitution"
      );
    }

    // Log the toast details
    console.log("🔔 [NOTIFY-TOAST] Toast details:", {
      message: processedMessage,
      title: processedTitle,
      variant: validVariants.includes(variant) ? variant : "default",
      duration:
        !isNaN(numericDuration) &&
        numericDuration >= 1000 &&
        numericDuration <= 30000
          ? numericDuration
          : 5000,
      position,
    });

    // Return toast data for frontend to display
    return {
      success: true,
      type: "toast",
      toast: {
        message: processedMessage,
        title: processedTitle,
        variant: validVariants.includes(variant) ? variant : "default",
        duration:
          !isNaN(numericDuration) &&
          numericDuration >= 1000 &&
          numericDuration <= 30000
            ? numericDuration
            : 5000,
        position,
      },
      context: context,
    };
  } catch (error) {
    console.error("❌ [NOTIFY-TOAST] Error:", error.message);

    // Return error but don't break workflow execution
    return {
      success: false,
      type: "toast",
      error: error.message,
      toast: {
        message: "Toast notification failed",
        title: "Error",
        variant: "destructive",
        duration: 5000,
      },
      context: context,
    };
  }
};

// PageRedirect block handler
const executePageRedirect = async (node, context, appId, userId = 1) => {
  try {
    console.log("🔄 [PAGE-REDIRECT] Processing page redirect for app:", appId);

    // Validate app access
    const hasAccess = await securityValidator.validateAppAccess(
      appId,
      userId,
      prisma
    );
    if (!hasAccess) {
      throw new Error("Access denied to this app");
    }

    const redirectConfig = node.data || {};
    const { targetPageId, url, openInNewTab } = redirectConfig;

    console.log("🔄 [PAGE-REDIRECT] Redirect configuration:", {
      targetPageId,
      url,
      openInNewTab: openInNewTab || false,
    });

    // Validate redirect target
    if (!targetPageId && !url) {
      throw new Error("No target page ID or URL specified for redirect");
    }

    // Prepare redirect data for frontend
    const redirectData = {
      type: targetPageId ? "page" : "url",
      target: targetPageId || url,
      openInNewTab: openInNewTab || false,
      timestamp: new Date().toISOString(),
    };

    console.log("✅ [PAGE-REDIRECT] Redirect prepared:", redirectData);

    return {
      success: true,
      type: "redirect",
      redirect: redirectData,
      context: {
        ...context,
        redirectProcessed: true,
        redirectTarget: redirectData.target,
        redirectType: redirectData.type,
      },
    };
  } catch (error) {
    console.error("❌ [PAGE-REDIRECT] Error processing redirect:", error);
    return {
      success: false,
      type: "redirect",
      error: error.message,
      context: context,
    };
  }
};

// PageGoBack block handler
const executePageGoBack = async (node, context, appId, userId = 1) => {
  try {
    console.log("⬅️ [PAGE-GO-BACK] Processing page go back for app:", appId);

    // Validate app access
    const hasAccess = await securityValidator.validateAppAccess(
      appId,
      userId,
      prisma
    );
    if (!hasAccess) {
      throw new Error("Access denied to this app");
    }

    console.log("⬅️ [PAGE-GO-BACK] Go back action prepared");

    return {
      success: true,
      type: "goBack",
      context: {
        ...context,
        goBackProcessed: true,
      },
    };
  } catch (error) {
    console.error("❌ [PAGE-GO-BACK] Error processing go back:", error);
    return {
      success: false,
      type: "goBack",
      error: error.message,
      context: context,
    };
  }
};

// Match block handler
const executeMatch = async (node, context, appId, userId) => {
  try {
    console.log("🔍 [MATCH] Processing match condition for app:", appId);

    // Validate app access
    const hasAccess = await securityValidator.validateAppAccess(
      appId,
      userId,
      prisma
    );
    if (!hasAccess) {
      throw new Error("Access denied to this app");
    }

    // Extract configuration
    const {
      leftValue,
      rightValue,
      comparisonType = "text",
      operator = "equals",
      options = {},
    } = node.data || {};

    // Validate required fields
    if (leftValue === undefined || leftValue === null) {
      throw new Error("Left value is required for match comparison");
    }

    if (rightValue === undefined || rightValue === null) {
      throw new Error("Right value is required for match comparison");
    }

    // Substitute context variables
    const processedLeft = substituteContextVariables(
      String(leftValue),
      context
    );
    const processedRight = substituteContextVariables(
      String(rightValue),
      context
    );

    console.log(
      `🔍 [MATCH] Comparing: "${processedLeft}" ${operator} "${processedRight}" (${comparisonType})`
    );

    // Perform comparison based on type
    let matches = false;

    try {
      switch (comparisonType) {
        case "text":
          matches = performTextComparison(
            processedLeft,
            processedRight,
            operator,
            options
          );
          break;
        case "number":
          matches = performNumberComparison(
            processedLeft,
            processedRight,
            operator,
            options
          );
          break;
        case "date":
          matches = performDateComparison(
            processedLeft,
            processedRight,
            operator,
            options
          );
          break;
        case "list":
          matches = performListComparison(
            processedLeft,
            processedRight,
            operator,
            options
          );
          break;
        default:
          console.warn(
            `⚠️ [MATCH] Unknown comparison type '${comparisonType}', using text comparison`
          );
          matches = performTextComparison(
            processedLeft,
            processedRight,
            operator,
            options
          );
      }
    } catch (comparisonError) {
      console.error("❌ [MATCH] Comparison error:", comparisonError.message);
      throw new Error(`Match comparison failed: ${comparisonError.message}`);
    }

    console.log(`🔍 [MATCH] Result: ${matches ? "✅ MATCH" : "❌ NO MATCH"}`);

    return {
      success: true,
      matches: matches,
      leftValue: processedLeft,
      rightValue: processedRight,
      operator: operator,
      comparisonType: comparisonType,
      context: context,
    };
  } catch (error) {
    console.error("❌ [MATCH] Error:", error.message);
    return {
      success: false,
      error: error.message,
      matches: false,
      context: context,
    };
  }
};

// Text comparison helper function
const performTextComparison = (left, right, operator, options = {}) => {
  const { ignoreCase = false, trimSpaces = false } = options;

  // Process values based on options
  let leftVal = String(left);
  let rightVal = String(right);

  if (trimSpaces) {
    leftVal = leftVal.trim();
    rightVal = rightVal.trim();
  }

  if (ignoreCase) {
    leftVal = leftVal.toLowerCase();
    rightVal = rightVal.toLowerCase();
  }

  switch (operator) {
    case "equals":
    case "equals_exactly":
      return leftVal === rightVal;
    case "not_equals":
      return leftVal !== rightVal;
    case "contains":
      return leftVal.includes(rightVal);
    case "not_contains":
      return !leftVal.includes(rightVal);
    case "starts_with":
      return leftVal.startsWith(rightVal);
    case "ends_with":
      return leftVal.endsWith(rightVal);
    case "is_empty":
      return leftVal === "" || leftVal === null || leftVal === undefined;
    case "is_not_empty":
      return leftVal !== "" && leftVal !== null && leftVal !== undefined;
    case "matches_pattern":
      try {
        const regex = new RegExp(rightVal, ignoreCase ? "i" : "");
        return regex.test(leftVal);
      } catch (regexError) {
        throw new Error(`Invalid regex pattern: ${rightVal}`);
      }
    default:
      throw new Error(`Unknown text operator: ${operator}`);
  }
};

// Number comparison helper function
const performNumberComparison = (left, right, operator, options = {}) => {
  const leftNum = parseFloat(left);
  const rightNum = parseFloat(right);

  if (isNaN(leftNum)) {
    throw new Error(`Left value "${left}" is not a valid number`);
  }

  if (isNaN(rightNum) && !["is_number", "is_not_number"].includes(operator)) {
    throw new Error(`Right value "${right}" is not a valid number`);
  }

  switch (operator) {
    case "equals":
      return leftNum === rightNum;
    case "not_equals":
      return leftNum !== rightNum;
    case "greater_than":
      return leftNum > rightNum;
    case "less_than":
      return leftNum < rightNum;
    case "greater_than_or_equal":
    case "at_least":
      return leftNum >= rightNum;
    case "less_than_or_equal":
    case "at_most":
      return leftNum <= rightNum;
    case "between":
      // For between, expect rightVal to be "min,max" format
      const [min, max] = String(right)
        .split(",")
        .map((v) => parseFloat(v.trim()));
      if (isNaN(min) || isNaN(max)) {
        throw new Error(
          `Between operator requires "min,max" format, got: ${right}`
        );
      }
      return leftNum >= min && leftNum <= max;
    case "is_number":
      return !isNaN(leftNum);
    case "is_not_number":
      return isNaN(leftNum);
    default:
      throw new Error(`Unknown number operator: ${operator}`);
  }
};

// Date comparison helper function
const performDateComparison = (left, right, operator, options = {}) => {
  const leftDate = new Date(left);
  const rightDate = new Date(right);

  if (isNaN(leftDate.getTime())) {
    throw new Error(`Left value "${left}" is not a valid date`);
  }

  // Special operators that don't need right date
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  switch (operator) {
    case "equals":
    case "is_exactly":
      if (isNaN(rightDate.getTime())) {
        throw new Error(`Right value "${right}" is not a valid date`);
      }
      return leftDate.getTime() === rightDate.getTime();
    case "not_equals":
      if (isNaN(rightDate.getTime())) {
        throw new Error(`Right value "${right}" is not a valid date`);
      }
      return leftDate.getTime() !== rightDate.getTime();
    case "is_after":
      if (isNaN(rightDate.getTime())) {
        throw new Error(`Right value "${right}" is not a valid date`);
      }
      return leftDate > rightDate;
    case "is_before":
      if (isNaN(rightDate.getTime())) {
        throw new Error(`Right value "${right}" is not a valid date`);
      }
      return leftDate < rightDate;
    case "is_today":
      const leftDateOnly = new Date(
        leftDate.getFullYear(),
        leftDate.getMonth(),
        leftDate.getDate()
      );
      return leftDateOnly.getTime() === today.getTime();
    case "is_this_week":
      const startOfWeek = new Date(today);
      startOfWeek.setDate(today.getDate() - today.getDay());
      const endOfWeek = new Date(startOfWeek);
      endOfWeek.setDate(startOfWeek.getDate() + 6);
      return leftDate >= startOfWeek && leftDate <= endOfWeek;
    case "is_this_month":
      return (
        leftDate.getFullYear() === now.getFullYear() &&
        leftDate.getMonth() === now.getMonth()
      );
    case "is_within_last_days":
      const days = parseInt(right);
      if (isNaN(days)) {
        throw new Error(
          `Right value "${right}" must be a number for within_last_days operator`
        );
      }
      const daysAgo = new Date(now);
      daysAgo.setDate(now.getDate() - days);
      return leftDate >= daysAgo && leftDate <= now;
    case "is_within_next_days":
      const nextDays = parseInt(right);
      if (isNaN(nextDays)) {
        throw new Error(
          `Right value "${right}" must be a number for within_next_days operator`
        );
      }
      const futureDate = new Date(now);
      futureDate.setDate(now.getDate() + nextDays);
      return leftDate >= now && leftDate <= futureDate;
    default:
      throw new Error(`Unknown date operator: ${operator}`);
  }
};

// List comparison helper function
const performListComparison = (left, right, operator, options = {}) => {
  const { ignoreCase = false } = options;

  // Parse left value as array if it's a string
  let leftArray;
  try {
    leftArray = typeof left === "string" ? JSON.parse(left) : left;
  } catch (parseError) {
    // If not JSON, treat as comma-separated string
    leftArray = String(left)
      .split(",")
      .map((item) => item.trim());
  }

  if (!Array.isArray(leftArray)) {
    throw new Error(`Left value "${left}" is not a valid array or list`);
  }

  // Parse right value based on operator
  let rightArray;
  if (["includes", "not_includes"].includes(operator)) {
    // Single value comparison
    rightArray = [String(right)];
  } else {
    // Multiple values comparison
    try {
      rightArray = typeof right === "string" ? JSON.parse(right) : right;
    } catch (parseError) {
      // If not JSON, treat as comma-separated string
      rightArray = String(right)
        .split(",")
        .map((item) => item.trim());
    }

    if (!Array.isArray(rightArray)) {
      rightArray = [String(right)];
    }
  }

  // Apply case insensitive comparison if needed
  if (ignoreCase) {
    leftArray = leftArray.map((item) => String(item).toLowerCase());
    rightArray = rightArray.map((item) => String(item).toLowerCase());
  } else {
    leftArray = leftArray.map((item) => String(item));
    rightArray = rightArray.map((item) => String(item));
  }

  switch (operator) {
    case "includes":
      return leftArray.includes(rightArray[0]);
    case "not_includes":
      return !leftArray.includes(rightArray[0]);
    case "includes_any_of":
      return rightArray.some((item) => leftArray.includes(item));
    case "includes_all_of":
      return rightArray.every((item) => leftArray.includes(item));
    case "includes_none_of":
      return !rightArray.some((item) => leftArray.includes(item));
    case "has_length":
      const expectedLength = parseInt(right);
      if (isNaN(expectedLength)) {
        throw new Error(
          `Right value "${right}" must be a number for has_length operator`
        );
      }
      return leftArray.length === expectedLength;
    case "has_length_greater_than":
      const minLength = parseInt(right);
      if (isNaN(minLength)) {
        throw new Error(
          `Right value "${right}" must be a number for has_length_greater_than operator`
        );
      }
      return leftArray.length > minLength;
    case "has_length_less_than":
      const maxLength = parseInt(right);
      if (isNaN(maxLength)) {
        throw new Error(
          `Right value "${right}" must be a number for has_length_less_than operator`
        );
      }
      return leftArray.length < maxLength;
    case "is_empty":
      return leftArray.length === 0;
    case "is_not_empty":
      return leftArray.length > 0;
    default:
      throw new Error(`Unknown list operator: ${operator}`);
  }
};

// Context variable substitution helper
const substituteContextVariables = (value, context) => {
  if (typeof value !== "string") return value;

  return value.replace(/\{\{([^}]+)\}\}/g, (match, path) => {
    const keys = path.split(".");
    let result = context;

    for (const key of keys) {
      result = result?.[key];
      if (result === undefined) break;
    }

    return result !== undefined ? result : match;
  });
};

// Date utility functions
const parseDate = (dateValue, format) => {
  if (!dateValue) return null;

  // Handle different input types
  if (dateValue instanceof Date) {
    return dateValue;
  }

  const dateStr = String(dateValue).trim();
  if (!dateStr) return null;

  // Auto-detect format if not specified
  if (!format || format === "auto-detect") {
    // Try ISO format first (YYYY-MM-DD)
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const date = new Date(dateStr + "T00:00:00.000Z");
      if (!isNaN(date.getTime())) return date;
    }

    // Try MM/DD/YYYY format
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(dateStr)) {
      const [month, day, year] = dateStr.split("/");
      const date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
      if (!isNaN(date.getTime())) return date;
    }

    // Try DD/MM/YYYY format
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(dateStr)) {
      const [day, month, year] = dateStr.split("/");
      const date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
      if (!isNaN(date.getTime())) return date;
    }

    // Try DD-MM-YYYY format
    if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(dateStr)) {
      const [day, month, year] = dateStr.split("-");
      const date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
      if (!isNaN(date.getTime())) return date;
    }

    // Try native Date parsing as fallback
    const date = new Date(dateStr);
    if (!isNaN(date.getTime())) return date;

    return null;
  }

  // Parse according to specified format
  switch (format) {
    case "YYYY-MM-DD":
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        return new Date(dateStr + "T00:00:00.000Z");
      }
      break;

    case "MM/DD/YYYY":
      if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(dateStr)) {
        const [month, day, year] = dateStr.split("/");
        return new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
      }
      break;

    case "DD/MM/YYYY":
      if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(dateStr)) {
        const [day, month, year] = dateStr.split("/");
        return new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
      }
      break;

    case "DD-MM-YYYY":
      if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(dateStr)) {
        const [day, month, year] = dateStr.split("-");
        return new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
      }
      break;

    default:
      // Try native parsing for custom formats
      const date = new Date(dateStr);
      if (!isNaN(date.getTime())) return date;
  }

  return null;
};

const formatDate = (date, format) => {
  if (!date || isNaN(date.getTime())) return "";

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  switch (format) {
    case "YYYY-MM-DD":
      return `${year}-${month}-${day}`;
    case "MM/DD/YYYY":
      return `${month}/${day}/${year}`;
    case "DD/MM/YYYY":
      return `${day}/${month}/${year}`;
    case "DD-MM-YYYY":
      return `${day}-${month}-${year}`;
    default:
      return `${year}-${month}-${day}`;
  }
};

const isLeapYear = (year) => {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
};

const calculateAge = (birthDate, currentDate) => {
  const birth = new Date(birthDate);
  const current = new Date(currentDate);

  let age = current.getFullYear() - birth.getFullYear();
  const monthDiff = current.getMonth() - birth.getMonth();

  if (
    monthDiff < 0 ||
    (monthDiff === 0 && current.getDate() < birth.getDate())
  ) {
    age--;
  }

  return age;
};

// Date validation helper function
const validateDateValue = (dateValue, rules, format) => {
  const errors = [];
  let isValid = true;
  let parsedDate = null;
  let formattedDate = null;

  // Check if value is provided when required
  if (rules.required && (!dateValue || dateValue.trim() === "")) {
    errors.push("Date is required");
    return { isValid: false, errors, parsedDate, formattedDate };
  }

  // If not required and empty, consider it valid
  if (!rules.required && (!dateValue || dateValue.trim() === "")) {
    return { isValid: true, errors: [], parsedDate: null, formattedDate: null };
  }

  // Parse the date value
  try {
    parsedDate = parseDate(dateValue, format);
    if (!parsedDate || isNaN(parsedDate.getTime())) {
      errors.push(
        `Invalid date format. Expected: ${
          format || "YYYY-MM-DD, MM/DD/YYYY, or DD/MM/YYYY"
        }`
      );
      isValid = false;
      return { isValid, errors, parsedDate: null, formattedDate };
    }
    formattedDate = formatDate(parsedDate, format || "YYYY-MM-DD");
  } catch (error) {
    errors.push(`Date parsing error: ${error.message}`);
    isValid = false;
    return { isValid, errors, parsedDate: null, formattedDate };
  }

  // Validate date range - minimum date
  if (rules.minDate) {
    const minDate = parseDate(rules.minDate, format);
    if (minDate && parsedDate < minDate) {
      errors.push(
        `Date must be after ${formatDate(minDate, format || "YYYY-MM-DD")}`
      );
      isValid = false;
    }
  }

  // Validate date range - maximum date
  if (rules.maxDate) {
    const maxDate = parseDate(rules.maxDate, format);
    if (maxDate && parsedDate > maxDate) {
      errors.push(
        `Date must be before ${formatDate(maxDate, format || "YYYY-MM-DD")}`
      );
      isValid = false;
    }
  }

  // Validate business days only
  if (rules.businessDaysOnly) {
    const dayOfWeek = parsedDate.getDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) {
      // Sunday = 0, Saturday = 6
      errors.push("Date must be a business day (Monday-Friday)");
      isValid = false;
    }
  }

  // Validate future dates only
  if (rules.futureOnly) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    parsedDate.setHours(0, 0, 0, 0);
    if (parsedDate <= today) {
      errors.push("Date must be in the future");
      isValid = false;
    }
  }

  // Validate past dates only
  if (rules.pastOnly) {
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    parsedDate.setHours(0, 0, 0, 0);
    if (parsedDate >= today) {
      errors.push("Date must be in the past");
      isValid = false;
    }
  }

  // Validate excluded dates
  if (rules.excludedDates && rules.excludedDates.length > 0) {
    const dateString = formatDate(parsedDate, "YYYY-MM-DD");
    if (rules.excludedDates.includes(dateString)) {
      errors.push("This date is not available");
      isValid = false;
    }
  }

  // Validate allowed days of week
  if (rules.allowedDaysOfWeek && rules.allowedDaysOfWeek.length > 0) {
    const dayOfWeek = parsedDate.getDay();
    if (!rules.allowedDaysOfWeek.includes(dayOfWeek)) {
      const dayNames = [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
      ];
      const allowedDayNames = rules.allowedDaysOfWeek.map(
        (day) => dayNames[day]
      );
      errors.push(`Date must be on: ${allowedDayNames.join(", ")}`);
      isValid = false;
    }
  }

  // Validate leap year dates
  if (
    rules.noLeapYear &&
    isLeapYear(parsedDate.getFullYear()) &&
    parsedDate.getMonth() === 1 &&
    parsedDate.getDate() === 29
  ) {
    errors.push("February 29th is not allowed");
    isValid = false;
  }

  // Validate age restrictions (for birth dates)
  if (rules.minAge || rules.maxAge) {
    const today = new Date();
    const age = calculateAge(parsedDate, today);

    if (rules.minAge && age < rules.minAge) {
      errors.push(`Age must be at least ${rules.minAge} years`);
      isValid = false;
    }

    if (rules.maxAge && age > rules.maxAge) {
      errors.push(`Age must be no more than ${rules.maxAge} years`);
      isValid = false;
    }
  }

  return { isValid, errors, parsedDate, formattedDate };
};

// DateValid block handler
const executeDateValid = async (node, context, appId) => {
  try {
    console.log("📅 [DATE-VALID] Starting date validation for app:", appId);

    const dateConfig = node.data || {};
    const { selectedElementIds, dateFormat, validationRules } = dateConfig;

    if (!selectedElementIds || selectedElementIds.length === 0) {
      console.warn("⚠️ [DATE-VALID] No date elements selected");
      return {
        success: false,
        error: "No date elements selected for validation",
        isValid: false,
        context: context,
      };
    }

    // Get form data from context (passed from frontend)
    const formData = context.formData || {};
    const validationResults = [];
    let allValid = true;
    let anyValid = false;

    console.log("📋 [DATE-VALID] Validation details:", {
      selectedElementIds,
      dateFormat: dateFormat || "auto-detect",
      validationRules: validationRules || {},
      formDataKeys: Object.keys(formData),
    });

    // Validate each selected date element
    for (const elementId of selectedElementIds) {
      const dateValue = formData[elementId];
      console.log(
        `📅 [DATE-VALID] Validating element ${elementId}:`,
        dateValue
      );

      const validation = validateDateValue(
        dateValue,
        validationRules || {},
        dateFormat
      );

      validationResults.push({
        elementId,
        value: dateValue,
        isValid: validation.isValid,
        errors: validation.errors,
        parsedDate: validation.parsedDate,
        formattedDate: validation.formattedDate,
      });

      if (!validation.isValid) {
        allValid = false;
      } else {
        anyValid = true;
      }
    }

    console.log("✅ [DATE-VALID] Validation complete:", {
      allValid,
      anyValid,
      validCount: validationResults.filter((r) => r.isValid).length,
      totalCount: validationResults.length,
    });

    return {
      success: true,
      isValid: allValid,
      allValid,
      anyValid,
      validationResults,
      elementCount: selectedElementIds.length,
      validCount: validationResults.filter((r) => r.isValid).length,
      message: `${validationResults.filter((r) => r.isValid).length}/${
        selectedElementIds.length
      } dates are valid`,
      context: {
        ...context,
        dateValidation: {
          results: validationResults,
          allValid,
          anyValid,
          validatedAt: new Date().toISOString(),
        },
      },
    };
  } catch (error) {
    console.error("❌ [DATE-VALID] Error:", error);
    return {
      success: false,
      error: error.message,
      isValid: false,
      context: context,
    };
  }
};

// OnDrop block handler
const executeOnDrop = async (node, context, appId, userId = 1) => {
  try {
    console.log("📁 [ON-DROP] Processing file drop for app:", appId);

    const dropConfig = node.data || {};
    const { files, position, elementId } = context.dropData || {};

    if (!files || files.length === 0) {
      return {
        success: false,
        error: "No files provided in drop event",
        context: context,
      };
    }

    console.log("📁 [ON-DROP] Drop configuration:", {
      acceptedTypes: dropConfig.acceptedTypes,
      maxFileSize: dropConfig.maxFileSize,
      allowMultiple: dropConfig.allowMultiple,
      targetElementId: dropConfig.targetElementId,
    });

    console.log("📁 [ON-DROP] Drop data:", {
      filesCount: files.length,
      elementId,
      position,
    });

    // Validate file types and sizes
    const validationResults = [];
    const processedFiles = [];

    for (const file of files) {
      const validation = validateDroppedFile(file, dropConfig);
      validationResults.push(validation);

      if (validation.valid) {
        try {
          // Process valid file (upload, store metadata)
          const processedFile = await processDroppedFile(
            file,
            appId,
            elementId,
            position,
            userId
          );
          processedFiles.push(processedFile);
          console.log(
            "✅ [ON-DROP] File processed successfully:",
            processedFile.name
          );
        } catch (error) {
          console.error("❌ [ON-DROP] File processing error:", error);
          validationResults[validationResults.length - 1].valid = false;
          validationResults[validationResults.length - 1].errors.push(
            `Processing failed: ${error.message}`
          );
        }
      } else {
        console.warn("⚠️ [ON-DROP] File validation failed:", validation.errors);
      }
    }

    const successCount = processedFiles.length;
    const totalCount = files.length;

    return {
      success: successCount > 0,
      message: `Processed ${successCount}/${totalCount} files successfully`,
      context: {
        ...context,
        dropResult: {
          files: processedFiles,
          validationResults,
          position,
          elementId,
          processedAt: new Date().toISOString(),
          successCount,
          totalCount,
        },
      },
    };
  } catch (error) {
    console.error("❌ [ON-DROP] Error:", error);
    return {
      success: false,
      error: error.message,
      context: context,
    };
  }
};

// File validation helper
const validateDroppedFile = (file, config) => {
  const errors = [];

  // Check file type
  if (config.acceptedTypes && config.acceptedTypes.length > 0) {
    const isValidType = config.acceptedTypes.some((type) => {
      if (type.endsWith("/*")) {
        return file.type.startsWith(type.slice(0, -1));
      }
      return file.type === type;
    });

    if (!isValidType) {
      errors.push(
        `Invalid file type: ${
          file.type
        }. Accepted types: ${config.acceptedTypes.join(", ")}`
      );
    }
  }

  // Check file size
  if (config.maxFileSize && file.size > config.maxFileSize) {
    const maxSizeMB = (config.maxFileSize / (1024 * 1024)).toFixed(1);
    const fileSizeMB = (file.size / (1024 * 1024)).toFixed(1);
    errors.push(`File too large: ${fileSizeMB}MB (max: ${maxSizeMB}MB)`);
  }

  // Check if multiple files are allowed
  if (!config.allowMultiple && config.fileCount > 1) {
    errors.push("Multiple files not allowed");
  }

  // Security checks
  // Check filename for security (prevent path traversal)
  if (
    file.name.includes("..") ||
    file.name.includes("/") ||
    file.name.includes("\\")
  ) {
    errors.push("Invalid filename: contains path traversal characters");
  }

  // Check filename length
  if (file.name.length > 255) {
    errors.push("Filename too long (max 255 characters)");
  }

  // Check for empty files
  if (file.size <= 0) {
    errors.push("File is empty");
  }

  // Check for potentially dangerous file extensions
  const dangerousExtensions = [
    ".exe",
    ".bat",
    ".cmd",
    ".scr",
    ".pif",
    ".com",
    ".vbs",
    ".js",
    ".jar",
  ];
  const fileExtension = path.extname(file.name).toLowerCase();
  if (dangerousExtensions.includes(fileExtension)) {
    errors.push(
      `File extension ${fileExtension} is not allowed for security reasons`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    file: {
      name: file.name,
      size: file.size,
      type: file.type,
      lastModified: file.lastModified,
      data: file.data,
    },
  };
};

// File processing helper
const processDroppedFile = async (
  file,
  appId,
  elementId,
  position,
  userId = 1
) => {
  try {
    // Create uploads directory if it doesn't exist
    const uploadsDir = path.join(__dirname, "../uploads");
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }

    // Generate unique filename
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    const extension = path.extname(file.name);
    const filename = `ondrop-${uniqueSuffix}${extension}`;
    const filePath = path.join(uploadsDir, filename);

    // Write file to disk (for base64 data)
    if (file.data) {
      // Handle base64 data
      const base64Data = file.data.replace(/^data:.*,/, "");
      fs.writeFileSync(filePath, base64Data, "base64");
    } else if (file.buffer) {
      // Handle buffer data
      fs.writeFileSync(filePath, file.buffer);
    } else {
      throw new Error("No file data provided");
    }

    // Generate file URL (using media route)
    const fileUrl = `/api/media/files/${filename}`;

    // Store file metadata in database
    const fileRecord = await prisma.mediaFile.create({
      data: {
        filename: filename,
        originalName: file.name,
        mimeType: file.type,
        size: file.size,
        path: filePath,
        url: fileUrl,
        userId: userId,
        appId: parseInt(appId),
        elementId: elementId,
        dropPosition: position ? JSON.stringify(position) : null,
        validationResult: JSON.stringify({ valid: true }),
        metadata: JSON.stringify({
          uploadMethod: "onDrop",
          originalName: file.name,
          processedAt: new Date().toISOString(),
        }),
      },
    });

    return {
      id: fileRecord.id,
      name: file.name,
      size: file.size,
      type: file.type,
      url: fileRecord.url,
      path: fileRecord.path,
      filename: fileRecord.filename,
    };
  } catch (error) {
    console.error("❌ [ON-DROP] File processing error:", error);
    throw error;
  }
};

/**
 * @route   POST /api/workflow/execute
 * @desc    Execute workflow with functional blocks
 * @access  Private
 */
router.post("/execute", authenticateToken, async (req, res) => {
  try {
    const { appId, workflowId, nodes, edges, context } = req.body;
    const userId = req.user.id;

    console.log("🚀 [WF-EXEC] Starting workflow execution:", {
      appId,
      workflowId,
      nodesCount: nodes?.length,
      edgesCount: edges?.length,
    });

    if (!appId || !nodes || !Array.isArray(nodes)) {
      return res.status(400).json({
        success: false,
        message: "appId and nodes array are required",
      });
    }

    // Verify user has access to this app
    const app = await prisma.app.findFirst({
      where: {
        id: parseInt(appId),
        ownerId: userId,
      },
    });

    if (!app) {
      return res.status(403).json({
        success: false,
        message: "Access denied to this app",
      });
    }

    const results = [];
    let currentContext = context || {};

    // Build a map of edges for quick lookup
    const edgeMap = {};
    if (edges && Array.isArray(edges)) {
      edges.forEach((edge) => {
        // Support both label and sourceHandle for connector types
        const connectorLabel = edge.label || edge.sourceHandle || "next";
        const key = `${edge.source}:${connectorLabel}`;
        edgeMap[key] = edge.target;

        console.log(`[WF-EXEC] Edge map entry: ${key} -> ${edge.target}`);
      });
    }

    console.log("[WF-EXEC] Edge map built:", edgeMap);

    // Create a map of nodes by ID for quick lookup
    const nodeMap = {};
    nodes.forEach((node) => {
      nodeMap[node.id] = node;
    });

    // Find the starting node (usually a trigger)
    let currentNodeId = null;
    for (const node of nodes) {
      if (node.data.category === "Triggers") {
        currentNodeId = node.id;
        break;
      }
    }

    if (!currentNodeId) {
      return res.status(400).json({
        success: false,
        message: "No trigger node found in workflow",
      });
    }

    // Execute nodes following the edge connections
    let executedNodeIds = new Set();
    let maxIterations = 100; // Prevent infinite loops
    let iteration = 0;

    while (currentNodeId && iteration < maxIterations) {
      iteration++;
      const node = nodeMap[currentNodeId];

      if (!node) {
        console.log(`⚠️ [WF-EXEC] Node not found: ${currentNodeId}`);
        break;
      }

      if (executedNodeIds.has(currentNodeId)) {
        console.log(
          `⚠️ [WF-EXEC] Circular reference detected at node: ${currentNodeId}`
        );
        break;
      }

      executedNodeIds.add(currentNodeId);

      console.log(
        `🔄 [WF-EXEC] Processing node ${iteration}: ${node.data.label} (${node.id})`
      );

      try {
        let result = null;

        // Handle different block types
        if (node.data.category === "Actions") {
          switch (node.data.label) {
            case "db.create":
              result = await executeDbCreate(
                node,
                currentContext,
                appId,
                userId
              );
              break;

            case "db.find":
              result = await executeDbFind(node, currentContext, appId, userId);
              break;

            case "db.update":
              result = await executeDbUpdate(
                node,
                currentContext,
                appId,
                userId
              );
              break;

            case "notify.toast":
              result = await executeNotifyToast(
                node,
                currentContext,
                appId,
                userId
              );
              break;

            case "page.redirect":
              result = await executePageRedirect(
                node,
                currentContext,
                appId,
                userId
              );
              break;

            case "page.goBack":
              result = await executePageGoBack(
                node,
                currentContext,
                appId,
                userId
              );
              break;

            default:
              console.log(
                `⚠️ [WF-EXEC] Unhandled action block: ${node.data.label}`
              );
              result = {
                success: true,
                message: `${node.data.label} executed (placeholder)`,
              };
          }
        } else if (node.data.category === "Conditions") {
          switch (node.data.label) {
            case "isFilled":
              result = await executeIsFilled(node, currentContext, appId);
              break;

            case "dateValid":
              result = await executeDateValid(node, currentContext, appId);
              break;

            case "match":
              result = await executeMatch(node, currentContext, appId, userId);
              break;

            default:
              console.log(
                `⚠️ [WF-EXEC] Unhandled condition block: ${node.data.label}`
              );
              result = {
                success: true,
                isFilled: true, // Default to true for unknown conditions
                message: `${node.data.label} processed (placeholder)`,
              };
          }
        } else if (node.data.category === "Triggers") {
          switch (node.data.label) {
            case "onClick":
              result = await executeOnClick(node, currentContext, appId);
              break;

            case "onPageLoad":
              result = await executeOnPageLoad(node, currentContext, appId);
              break;

            case "onSubmit":
              result = await executeOnSubmit(node, currentContext, appId);
              break;

            case "onDrop":
              result = await executeOnDrop(node, currentContext, appId, userId);
              break;

            default:
              console.log(
                `⚠️ [WF-EXEC] Unhandled trigger block: ${node.data.label}`
              );
              result = {
                success: true,
                message: `${node.data.label} triggered (placeholder)`,
              };
          }
        } else {
          // For other block types, just log and continue
          result = { success: true, message: `${node.data.label} processed` };
        }

        results.push({
          nodeId: node.id,
          nodeLabel: node.data.label,
          result,
        });

        // Update context with result data
        if (result && typeof result === "object") {
          currentContext = { ...currentContext, ...result };
        }

        // Determine next node based on condition result or edge label
        let nextNodeId = null;

        if (node.data.category === "Conditions") {
          // For condition nodes, check the result and follow appropriate connector
          const conditionResult =
            result?.isFilled || result?.isValid || result?.match || false;
          const connectorLabel = conditionResult ? "yes" : "no";
          const edgeKey = `${node.id}:${connectorLabel}`;
          nextNodeId = edgeMap[edgeKey];

          console.log(
            `🔀 [WF-EXEC] Condition result: ${conditionResult}, following "${connectorLabel}" connector`
          );
          console.log(`🔀 [WF-EXEC] Looking for edge key: ${edgeKey}`);
          console.log(`🔀 [WF-EXEC] Next node ID: ${nextNodeId}`);
          console.log(
            `🔀 [WF-EXEC] Available edge keys:`,
            Object.keys(edgeMap).filter((k) => k.startsWith(node.id))
          );
        } else {
          // For other nodes, follow the "next" connector
          const edgeKey = `${node.id}:next`;
          nextNodeId = edgeMap[edgeKey];
          console.log(
            `🔀 [WF-EXEC] Following "next" connector for ${node.data.label}`
          );
          console.log(
            `🔀 [WF-EXEC] Edge key: ${edgeKey}, Next node ID: ${nextNodeId}`
          );
        }

        currentNodeId = nextNodeId;
      } catch (error) {
        console.error(
          `❌ [WF-EXEC] Error in node ${node.data.label}:`,
          error.message
        );

        results.push({
          nodeId: node.id,
          nodeLabel: node.data.label,
          error: error.message,
        });

        // Stop execution on error
        break;
      }
    }

    if (iteration >= maxIterations) {
      console.warn("⚠️ [WF-EXEC] Max iterations reached, stopping workflow");
    }

    console.log("✅ [WF-EXEC] Workflow execution completed");

    res.json({
      success: true,
      message: "Workflow executed successfully",
      results,
      context: currentContext,
    });
  } catch (error) {
    console.error("❌ [WF-EXEC] Workflow execution failed:", error);
    res.status(500).json({
      success: false,
      message: "Workflow execution failed",
      error: error.message,
    });
  }
});

module.exports = router;
