use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::AppHandle;

pub fn build_app_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let settings_item = MenuItemBuilder::with_id("open-settings", "Settings…")
        .accelerator("CmdOrCtrl+,")
        .build(app)?;
    let manage_vaults_app = MenuItemBuilder::with_id("manage-vaults", "Manage Vaults…")
        .accelerator("CmdOrCtrl+Shift+V")
        .build(app)?;

    let app_submenu = SubmenuBuilder::new(app, "SuperLearn")
        .about(None)
        .separator()
        .item(&settings_item)
        .item(&manage_vaults_app)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let new_vault = MenuItemBuilder::with_id("new-vault", "New Vault…").build(app)?;
    let open_vault_item = MenuItemBuilder::with_id("open-vault", "Open Vault…").build(app)?;
    let switch_vault = MenuItemBuilder::with_id("manage-vaults", "Switch Vault…")
        .accelerator("CmdOrCtrl+Shift+O")
        .build(app)?;
    let new_note = MenuItemBuilder::with_id("new-note", "New Note")
        .accelerator("CmdOrCtrl+Shift+N")
        .build(app)?;
    let new_folder = MenuItemBuilder::with_id("new-folder", "New Folder (Canvas)")
        .accelerator("CmdOrCtrl+Alt+N")
        .build(app)?;
    let add_image = MenuItemBuilder::with_id("add-image", "Add Image to Canvas…").build(app)?;
    let reveal_vault =
        MenuItemBuilder::with_id("reveal-vault", "Reveal Vault in Finder").build(app)?;
    let export_md =
        MenuItemBuilder::with_id("export-markdown", "Export Active Folder as Markdown…")
            .build(app)?;

    let file_submenu = SubmenuBuilder::new(app, "File")
        .item(&new_vault)
        .item(&open_vault_item)
        .item(&switch_vault)
        .separator()
        .item(&new_note)
        .item(&new_folder)
        .item(&add_image)
        .separator()
        .item(&reveal_vault)
        .item(&export_md)
        .separator()
        .close_window()
        .build()?;

    let edit_submenu = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    let view_canvas = MenuItemBuilder::with_id("view-canvas", "Spatial Canvas")
        .accelerator("CmdOrCtrl+1")
        .build(app)?;
    let view_flashcards = MenuItemBuilder::with_id("view-flashcards", "Flashcards")
        .accelerator("CmdOrCtrl+2")
        .build(app)?;
    let toggle_sidebar = MenuItemBuilder::with_id("toggle-sidebar", "Toggle File Explorer")
        .accelerator("CmdOrCtrl+\\")
        .build(app)?;
    let toggle_inspector = MenuItemBuilder::with_id("toggle-inspector", "Toggle Inspector Panel")
        .accelerator("CmdOrCtrl+Shift+\\")
        .build(app)?;
    let cmd_palette = MenuItemBuilder::with_id("command-palette", "Command Palette…")
        .accelerator("CmdOrCtrl+K")
        .build(app)?;
    let quick_switcher = MenuItemBuilder::with_id("quick-switcher", "Universal Quick Switcher…")
        .accelerator("CmdOrCtrl+O")
        .build(app)?;
    let fit_canvas = MenuItemBuilder::with_id("fit-canvas", "Fit Canvas to Screen").build(app)?;

    let view_submenu = SubmenuBuilder::new(app, "View")
        .item(&view_canvas)
        .item(&view_flashcards)
        .separator()
        .item(&toggle_sidebar)
        .item(&toggle_inspector)
        .item(&quick_switcher)
        .item(&cmd_palette)
        .separator()
        .item(&fit_canvas)
        .separator()
        .item(&PredefinedMenuItem::fullscreen(app, None)?)
        .build()?;

    let append_web = MenuItemBuilder::with_id("append-web", "Search / Append Web Page…")
        .accelerator("CmdOrCtrl+L")
        .build(app)?;
    let new_goal = MenuItemBuilder::with_id("new-goal", "New Goal / Checklist").build(app)?;
    let new_flashcard =
        MenuItemBuilder::with_id("new-flashcard", "New Flashcard Stack").build(app)?;
    let add_pdf = MenuItemBuilder::with_id("add-pdf", "Add PDF to Canvas…").build(app)?;
    let ai_organize =
        MenuItemBuilder::with_id("ai-organize", "Organize Canvas with AI…").build(app)?;
    let arrange_tree =
        MenuItemBuilder::with_id("arrange-tree", "Arrange Reading Tree (L→R)").build(app)?;

    let canvas_submenu = SubmenuBuilder::new(app, "Canvas")
        .item(&append_web)
        .item(&new_goal)
        .item(&new_flashcard)
        .item(&add_image)
        .item(&add_pdf)
        .separator()
        .item(&ai_organize)
        .item(&arrange_tree)
        .build()?;

    let window_submenu = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .close_window()
        .build()?;

    let shortcuts_item =
        MenuItemBuilder::with_id("show-shortcuts", "Keyboard Shortcuts").build(app)?;
    let cli_settings =
        MenuItemBuilder::with_id("open-cli-settings", "AI CLI Engine Settings…").build(app)?;

    let help_submenu = SubmenuBuilder::new(app, "Help")
        .item(&shortcuts_item)
        .item(&cli_settings)
        .build()?;

    MenuBuilder::new(app)
        .item(&app_submenu)
        .item(&file_submenu)
        .item(&edit_submenu)
        .item(&view_submenu)
        .item(&canvas_submenu)
        .item(&window_submenu)
        .item(&help_submenu)
        .build()
}
