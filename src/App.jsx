<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>MoveBack Admin Portal</title>
    <style>
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #f4f7f8;
        color: #102428;
        -webkit-font-smoothing: antialiased;
      }
      @keyframes mb-spin {
        to { transform: rotate(360deg); }
      }
      .mb-spinner {
        display: inline-block;
        width: 14px;
        height: 14px;
        border: 2px solid currentColor;
        border-right-color: transparent;
        border-radius: 50%;
        animation: mb-spin 0.7s linear infinite;
        vertical-align: middle;
        flex-shrink: 0;
      }
      .mb-spinner-lg {
        width: 28px;
        height: 28px;
        border-width: 3px;
        color: #006b76;
      }
      .mb-page {
        max-width: 1080px;
        margin: 0 auto;
        padding: 20px 16px 48px;
      }
      .mb-stats-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 12px;
        margin-bottom: 16px;
      }
      .mb-customer-row {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 14px;
      }
      .mb-customer-info {
        min-width: 0;
        flex: 1 1 auto;
        overflow-wrap: anywhere;
      }
      .mb-actions {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
        justify-content: flex-end;
        flex-shrink: 0;
      }
      .mb-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 9px 14px;
        min-height: 40px;
        border-radius: 9px;
        border: none;
        cursor: pointer;
        font-weight: 600;
        font-size: 13px;
        transition: opacity 0.15s ease;
      }
      .mb-btn:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
      .mb-toggle-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }
      @media (max-width: 680px) {
        .mb-page {
          padding: 14px 12px 36px;
        }
        .mb-stats-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }
        .mb-toggle-grid {
          grid-template-columns: 1fr;
        }
        .mb-customer-row {
          flex-direction: column;
          align-items: stretch;
        }
        .mb-actions {
          justify-content: stretch;
          width: 100%;
        }
        .mb-actions .mb-btn {
          flex: 1 1 calc(50% - 4px);
          min-height: 44px;
        }
        .mb-header-actions {
          width: 100%;
        }
        .mb-header-actions .mb-btn {
          flex: 1 1 auto;
        }
      }
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
