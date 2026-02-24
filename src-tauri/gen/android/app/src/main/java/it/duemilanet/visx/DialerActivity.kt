package it.duemilanet.visx

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.util.Log
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.floatingactionbutton.FloatingActionButton

/**
 * DIALER_UI: Activity for making new calls and transferring calls
 *
 * Features:
 * - Search contacts or enter number directly
 * - Numpad overlay for manual number entry
 * - Letter-indexed contact list with avatar initials
 * - Dark/light theme support
 * - Transfer mode: shows active call header and "Chiamate correnti" * - Call mode: hides transfer-specific sections
 *
 * */
class DialerActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "DialerActivity"
        const val EXTRA_MODE = "mode"
        const val MODE_CALL = "call"
        const val MODE_TRANSFER = "transfer"
        const val EXTRA_CALLER_NAME = "caller_name"
        const val EXTRA_CALLER_NUMBER = "caller_number"
    }

    // Mode: "call" for new calls, "transfer" for call transfer
    private var mode: String = MODE_CALL
    private var callerName: String? = null
    private var callerNumber: String? = null

    // UI elements
    private lateinit var dialerRoot: View
    private lateinit var activeCallHeader: LinearLayout
    private lateinit var headerCallerName: TextView
    private lateinit var headerCallStatus: TextView
    private lateinit var titleBar: LinearLayout
    private lateinit var title: TextView
    private lateinit var backButton: ImageView
    private lateinit var currentCallsSection: LinearLayout
    private lateinit var currentCallsLabel: TextView
    private lateinit var currentCallsStatus: TextView
    private lateinit var heldCallsList: RecyclerView
    private lateinit var searchContainer: LinearLayout
    private lateinit var searchInput: EditText
    private lateinit var searchIcon: ImageView
    private lateinit var clearButton: ImageView
    private lateinit var chipAll: TextView
    private lateinit var chipDevice: TextView
    private lateinit var chipContacts: TextView
    private lateinit var chipUsers: TextView
    private lateinit var chipExtensions: TextView
    private lateinit var linesSubtabsContainer: LinearLayout
    private lateinit var subtabLines: TextView
    private lateinit var subtabDepartments: TextView
    private var selectedSource: String = "all"
    private var selectedLinesSubtab: String = "lines"  // "lines" or "departments"
    private var secureStorage: SecureStorageManager? = null
    private lateinit var loadingIndicator: ProgressBar
    private lateinit var emptyMessage: TextView
    private lateinit var contactsList: RecyclerView
    private lateinit var numpadOverlay: FrameLayout
    private lateinit var numpadBackdrop: View
    private lateinit var numpadContainer: LinearLayout
    private lateinit var numpadDisplay: EditText
    private lateinit var numpadCallButton: ImageView
    private lateinit var fabNumpad: FloatingActionButton

    // Data
    private val contacts = mutableListOf<ContactItem>()
    private val groupedContacts = mutableListOf<GroupedContact>()
    private lateinit var adapter: ContactsAdapter
    private lateinit var groupedAdapter: GroupedContactsAdapter
    private lateinit var contactsApiClient: ContactsApiClient

    // ATTENDED_TRANSFER: Data for held calls display
    private val heldCalls = mutableListOf<LinphoneManager.HeldCallInfo>()
    private lateinit var heldCallsAdapter: HeldCallsAdapter

    // Theme
    private var themeHelper: ThemeHelper? = null
    private var isDarkTheme: Boolean = false

    // MULTI_CALL_FIX: Track outgoing call state
private var isCallInProgress = false
    private var pendingCallName: String? = null
    private var pendingCallNumber: String? = null

    // MULTI_CALL_FIX: BroadcastReceivers for call state changes
    private val callConnectedReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context, intent: android.content.Intent) {
            if (!isCallInProgress) return
            val connectedName = intent.getStringExtra("caller_name") ?: pendingCallName ?: "Unknown"
            val connectedNumber = intent.getStringExtra("caller_number") ?: pendingCallNumber ?: ""
            val connectedCallId = intent.getStringExtra("call_id")
            val connectedAvatarUrl = intent.getStringExtra("avatar_url")
            Log.i(TAG, " Received CALL_CONNECTED - call answered, launching CallActivity with new data")
            isCallInProgress = false

            // Launch CallActivity with the new call data
            val callActivityIntent = android.content.Intent(this@DialerActivity, CallActivity::class.java).apply {
                putExtra("name", connectedName)
                putExtra("number", connectedNumber)
                putExtra("call_id", connectedCallId)
                putExtra("is_active", true)
                if (connectedAvatarUrl != null) {
                    putExtra("avatar_url", connectedAvatarUrl)
                }
                // ANR_FIX_9: Use original flags - NO finish() call
                // DialerActivity stays in background and responds to FocusEvent
                flags = android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            startActivity(callActivityIntent)
        }
    }

    private val callErrorReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context, intent: android.content.Intent) {
            if (!isCallInProgress) return
            val errorMessage = intent.getStringExtra("error_message") ?: LocalizedStrings.get(this@DialerActivity, LocalizedStrings.CALL_ERROR)
            Log.i(TAG, " Received CALL_ERROR: $errorMessage")
            isCallInProgress = false
            runOnUiThread {
                // Show error message
                loadingIndicator.visibility = View.GONE
                emptyMessage.visibility = View.VISIBLE
                emptyMessage.text = errorMessage
                emptyMessage.setTextColor(Color.parseColor("#F44336"))
                // Hide hangup FAB while showing error
                fabNumpad.visibility = View.GONE

                // After 2 seconds, restore normal UI
                android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                    restoreDialerUI()
                }, 2000)
            }
        }
    }

    private val callOutgoingReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context, intent: android.content.Intent) {
            if (!isCallInProgress) return
            val outgoingName = intent.getStringExtra("caller_name") ?: pendingCallName ?: "Unknown"
            val outgoingNumber = intent.getStringExtra("caller_number") ?: pendingCallNumber ?: ""
            val outgoingCallId = intent.getStringExtra("call_id")
            Log.i(TAG, " Received CALL_OUTGOING: $outgoingName - launching CallActivity")
            isCallInProgress = false

            // RINGING_GO_TO_CALL: When call starts ringing, go directly to CallActivity
            val callActivityIntent = android.content.Intent(this@DialerActivity, CallActivity::class.java).apply {
                putExtra("name", outgoingName)
                putExtra("number", outgoingNumber)
                putExtra("call_id", outgoingCallId)
                putExtra("is_active", true)
                // ANR_FIX_9: Use original flags - NO finish() call
                flags = android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            startActivity(callActivityIntent)
        }
    }

    private var areReceiversRegistered = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Show over lockscreen
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            )
        }

        setContentView(R.layout.activity_dialer)

        // Lock rotation to portrait on phones, allow on tablets (>=600dp)
        val isTablet = resources.configuration.smallestScreenWidthDp >= 600
        if (!isTablet) {
            requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        }

        // Get mode from intent
        mode = intent.getStringExtra(EXTRA_MODE) ?: MODE_CALL
        callerName = intent.getStringExtra(EXTRA_CALLER_NAME)
        callerNumber = intent.getStringExtra(EXTRA_CALLER_NUMBER)

        Log.i(TAG, "DialerActivity created - mode: $mode")

        // Initialize API client
        contactsApiClient = ContactsApiClient(this)

        initializeUI()
        setupListeners()
        applyTheme()
        configureForMode()
        registerCallReceivers()
    }

    // MULTI_CALL_FIX: Register broadcast receivers for call state changes
    private fun registerCallReceivers() {
        try {
            val connectedFilter = android.content.IntentFilter("it.duemilanet.visx.CALL_CONNECTED")
            val errorFilter = android.content.IntentFilter("it.duemilanet.visx.CALL_ERROR")
            val outgoingFilter = android.content.IntentFilter("it.duemilanet.visx.CALL_OUTGOING")

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(callConnectedReceiver, connectedFilter, Context.RECEIVER_NOT_EXPORTED)
                registerReceiver(callErrorReceiver, errorFilter, Context.RECEIVER_NOT_EXPORTED)
                registerReceiver(callOutgoingReceiver, outgoingFilter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                registerReceiver(callConnectedReceiver, connectedFilter)
                registerReceiver(callErrorReceiver, errorFilter)
                registerReceiver(callOutgoingReceiver, outgoingFilter)
            }
            areReceiversRegistered = true
            Log.i(TAG, " Call state receivers registered")
        } catch (e: Exception) {
            Log.e(TAG, " Failed to register call receivers: ${e.message}", e)
        }
    }

    private fun unregisterCallReceivers() {
        try {
            if (areReceiversRegistered) {
                unregisterReceiver(callConnectedReceiver)
                unregisterReceiver(callErrorReceiver)
                unregisterReceiver(callOutgoingReceiver)
                areReceiversRegistered = false
                Log.i(TAG, " Call state receivers unregistered")
            }
        } catch (e: Exception) {
            Log.e(TAG, " Failed to unregister call receivers: ${e.message}", e)
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        unregisterCallReceivers()
    }

    private fun initializeUI() {
        dialerRoot = findViewById(R.id.dialer_root)
        activeCallHeader = findViewById(R.id.active_call_header)
        headerCallerName = findViewById(R.id.header_caller_name)
        headerCallStatus = findViewById(R.id.header_call_status)
        titleBar = findViewById(R.id.title_bar)
        title = findViewById(R.id.title)
        backButton = findViewById(R.id.back_button)
        currentCallsSection = findViewById(R.id.current_calls_section)
        currentCallsLabel = findViewById(R.id.current_calls_label)
        currentCallsStatus = findViewById(R.id.current_calls_status)
        heldCallsList = findViewById(R.id.held_calls_list)
        searchContainer = findViewById(R.id.search_container)
        searchInput = findViewById(R.id.search_input)
        searchIcon = findViewById(R.id.search_icon)
        clearButton = findViewById(R.id.clear_button)
        chipAll = findViewById(R.id.chip_all)
        chipDevice = findViewById(R.id.chip_device)
        chipContacts = findViewById(R.id.chip_contacts)
        chipUsers = findViewById(R.id.chip_users)
        chipExtensions = findViewById(R.id.chip_extensions)
        linesSubtabsContainer = findViewById(R.id.lines_subtabs_container)
        subtabLines = findViewById(R.id.subtab_lines)
        subtabDepartments = findViewById(R.id.subtab_departments)
        loadingIndicator = findViewById(R.id.loading_indicator)
        emptyMessage = findViewById(R.id.empty_message)
        contactsList = findViewById(R.id.contacts_list)
        numpadOverlay = findViewById(R.id.numpad_overlay)
        numpadBackdrop = findViewById(R.id.numpad_backdrop)
        numpadContainer = findViewById(R.id.numpad_container)
        numpadDisplay = findViewById(R.id.numpad_display)
        numpadCallButton = findViewById(R.id.numpad_call_button)
        fabNumpad = findViewById(R.id.fab_numpad)

        // Setup RecyclerView for grouped contacts
        groupedAdapter = GroupedContactsAdapter(groupedContacts) { contact ->
            onGroupedContactSelected(contact)
        }
        contactsList.layoutManager = LinearLayoutManager(this)
        contactsList.adapter = groupedAdapter

        // Legacy adapter for compatibility (not used with grouped view)
        adapter = ContactsAdapter(contacts) { contact ->
            onContactSelected(contact)
        }

        // ATTENDED_TRANSFER: Setup RecyclerView for held calls
        heldCallsAdapter = HeldCallsAdapter(heldCalls) { heldCall ->
            onHeldCallSelected(heldCall)
        }
        heldCallsList.layoutManager = LinearLayoutManager(this)
        heldCallsList.adapter = heldCallsAdapter

        // LOCALIZATION: Set hint and label texts programmatically
        searchInput.hint = LocalizedStrings.get(this, LocalizedStrings.SEARCH_CONTACTS_OR_NUMBER)
        numpadDisplay.hint = LocalizedStrings.get(this, LocalizedStrings.ENTER_NUMBER)
        currentCallsLabel.text = LocalizedStrings.get(this, LocalizedStrings.CURRENT_CALLS)
        currentCallsStatus.text = LocalizedStrings.get(this, LocalizedStrings.NO_OTHER_CALLS)
        emptyMessage.text = LocalizedStrings.get(this, LocalizedStrings.TYPE_TO_SEARCH)

        // Initialize SecureStorage and load saved source preference
        try {
            secureStorage = SecureStorageManager(this)
            selectedSource = secureStorage?.getSearchSource() ?: "all"
            Log.i(TAG, " Loaded search source preference: $selectedSource")
        } catch (e: Exception) {
            Log.e(TAG, " Failed to load search source: ${e.message}")
            selectedSource = "all"
        }

        // Setup chip click listeners
        setupChipListeners()
        updateChipSelection()

        // Setup sub-tab listeners for Lines
        setupLinesSubtabListeners()

        // Show sub-tabs if "lines" was saved as preference
        updateLinesSubtabsVisibility()
        updateLinesSubtabSelection()

        // If lines source is selected, load data immediately
        if (selectedSource == "lines") {
            performSearch("")
        }

        Log.i(TAG, "UI initialized")
    }

    private fun setupListeners() {
        // Back button - use same logic as onBackPressed
        backButton.setOnClickListener {
            onBackPressed()
        }

        // Search input
        searchInput.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                val query = s?.toString() ?: ""
                onSearchQueryChanged(query)
            }
            override fun afterTextChanged(s: Editable?) {}
        })

        searchInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_SEARCH) {
                val query = searchInput.text.toString()
                if (query.isNotEmpty()) {
                    performSearch(query)
                }
                true
            } else false
        }

        // Clear button
        clearButton.setOnClickListener {
            searchInput.text.clear()
            clearButton.visibility = View.GONE
        }

        // FAB - show numpad
        fabNumpad.setOnClickListener {
            showNumpad()
        }

        // Numpad backdrop - hide numpad
        numpadBackdrop.setOnClickListener {
            hideNumpad()
        }

        // Numpad call button
        numpadCallButton.setOnClickListener {
            val number = numpadDisplay.text.toString().trim()
            if (number.isNotEmpty()) {
                executeAction(number, number)
            }
        }

        // Setup numpad buttons
        setupNumpadButtons()

        Log.i(TAG, "Listeners setup complete")
    }

    private fun setupNumpadButtons() {
        // Setup each numpad button individually
        findViewById<Button>(R.id.btn_0)?.setOnClickListener { numpadDisplay.append("0") }
        findViewById<Button>(R.id.btn_1)?.setOnClickListener { numpadDisplay.append("1") }
        findViewById<Button>(R.id.btn_2)?.setOnClickListener { numpadDisplay.append("2") }
        findViewById<Button>(R.id.btn_3)?.setOnClickListener { numpadDisplay.append("3") }
        findViewById<Button>(R.id.btn_4)?.setOnClickListener { numpadDisplay.append("4") }
        findViewById<Button>(R.id.btn_5)?.setOnClickListener { numpadDisplay.append("5") }
        findViewById<Button>(R.id.btn_6)?.setOnClickListener { numpadDisplay.append("6") }
        findViewById<Button>(R.id.btn_7)?.setOnClickListener { numpadDisplay.append("7") }
        findViewById<Button>(R.id.btn_8)?.setOnClickListener { numpadDisplay.append("8") }
        findViewById<Button>(R.id.btn_9)?.setOnClickListener { numpadDisplay.append("9") }
        findViewById<Button>(R.id.btn_star)?.setOnClickListener { numpadDisplay.append("*") }
        findViewById<Button>(R.id.btn_hash)?.setOnClickListener { numpadDisplay.append("#") }

        // BACKSPACE_BUTTON: Setup backspace button to delete last character
findViewById<ImageView>(R.id.numpad_backspace)?.setOnClickListener {
            val currentText = numpadDisplay.text.toString()
            if (currentText.isNotEmpty()) {
                numpadDisplay.setText(currentText.dropLast(1))
                numpadDisplay.setSelection(numpadDisplay.text.length)
            }
        }

        // Long press on backspace clears all
        findViewById<ImageView>(R.id.numpad_backspace)?.setOnLongClickListener {
            numpadDisplay.setText("")
            true
        }
    }

    private fun setupChipListeners() {
        val chips = listOf(
            chipAll to "all",
            chipDevice to "device",
            chipContacts to "contacts",
            chipUsers to "lines",        // Interni = linee del centralino
            chipExtensions to "users"    // Utenti = persone/colleghi
        )

        chips.forEach { (chip, source) ->
            chip.setOnClickListener {
                if (selectedSource != source) {
                    selectedSource = source
                    updateChipSelection()
                    saveSourcePreference()

                    // Show/hide sub-tabs based on source
                    updateLinesSubtabsVisibility()

                    // For lines, check subtab selection
                    // For other sources, run normal search
                    val currentQuery = searchInput.text.toString()
                    if (source == "lines") {
                        // Reset to "lines" subtab when selecting Interni chip
                        selectedLinesSubtab = "lines"
                        updateLinesSubtabSelection()
                        performSearch(currentQuery)
                    } else if (source == "users") {
                        performSearch(currentQuery)
                    } else if (currentQuery.length >= 2) {
                        performSearch(currentQuery)
                    } else {
                        // Clear results for other sources without query
                        clearResults()
                    }
                }
            }
        }
    }

    private fun setupLinesSubtabListeners() {
        subtabLines.setOnClickListener {
            if (selectedLinesSubtab != "lines") {
                selectedLinesSubtab = "lines"
                updateLinesSubtabSelection()
                val currentQuery = searchInput.text.toString()
                performSearch(currentQuery)
            }
        }

        subtabDepartments.setOnClickListener {
            if (selectedLinesSubtab != "departments") {
                selectedLinesSubtab = "departments"
                updateLinesSubtabSelection()
                val currentQuery = searchInput.text.toString()
                performSearch(currentQuery)
            }
        }
    }

    private fun updateLinesSubtabsVisibility() {
        linesSubtabsContainer.visibility = if (selectedSource == "lines") View.VISIBLE else View.GONE
    }

    private fun updateLinesSubtabSelection() {
        if (selectedLinesSubtab == "lines") {
            subtabLines.setBackgroundResource(R.drawable.chip_selected_background)
            subtabLines.setTextColor(Color.WHITE)
            subtabDepartments.setBackgroundResource(R.drawable.chip_unselected_background)
            val textColor = if (isDarkTheme) Color.parseColor("#CCCCCC") else Color.parseColor("#666666")
            subtabDepartments.setTextColor(textColor)
        } else {
            subtabDepartments.setBackgroundResource(R.drawable.chip_selected_background)
            subtabDepartments.setTextColor(Color.WHITE)
            subtabLines.setBackgroundResource(R.drawable.chip_unselected_background)
            val textColor = if (isDarkTheme) Color.parseColor("#CCCCCC") else Color.parseColor("#666666")
            subtabLines.setTextColor(textColor)
        }
    }

    private fun updateChipSelection() {
        val chips = listOf(
            chipAll to "all",
            chipDevice to "device",
            chipContacts to "contacts",
            chipUsers to "lines",        // Interni = linee del centralino
            chipExtensions to "users"    // Utenti = persone/colleghi
        )

        chips.forEach { (chip, source) ->
            if (source == selectedSource) {
                chip.setBackgroundResource(R.drawable.chip_selected_background)
                chip.setTextColor(Color.WHITE)
            } else {
                chip.setBackgroundResource(R.drawable.chip_unselected_background)
                // Use theme-appropriate text color
                val textColor = if (isDarkTheme) Color.parseColor("#CCCCCC") else Color.parseColor("#666666")
                chip.setTextColor(textColor)
            }
        }
    }

    private fun saveSourcePreference() {
        try {
            secureStorage?.setSearchSource(selectedSource)
            Log.i(TAG, " Saved search source preference: $selectedSource")
        } catch (e: Exception) {
            Log.e(TAG, " Failed to save search source: ${e.message}")
        }
    }

    private fun showNumpad() {
        numpadOverlay.visibility = View.VISIBLE
        fabNumpad.visibility = View.GONE
        numpadDisplay.requestFocus()

        // Hide keyboard from search
        val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        imm.hideSoftInputFromWindow(searchInput.windowToken, 0)
    }

    private fun hideNumpad() {
        numpadOverlay.visibility = View.GONE
        fabNumpad.visibility = View.VISIBLE
    }

    private fun configureForMode() {
        when (mode) {
            MODE_TRANSFER -> {
                // Show active call header
                activeCallHeader.visibility = View.VISIBLE
                headerCallerName.text = callerName ?: LocalizedStrings.get(this, LocalizedStrings.CALL)
                headerCallStatus.text = LocalizedStrings.get(this, LocalizedStrings.ACTIVE)

                // Show "Chiamate correnti" section
                currentCallsSection.visibility = View.VISIBLE

                // Update title
                title.text = LocalizedStrings.get(this, LocalizedStrings.TRANSFER_TO)

                // ATTENDED_TRANSFER: Load held calls
                loadHeldCalls()

                Log.i(TAG, "Configured for TRANSFER mode")
            }
            MODE_CALL -> {
                // Hide transfer-specific UI
                activeCallHeader.visibility = View.GONE
                currentCallsSection.visibility = View.GONE

                // Update title
                title.text = LocalizedStrings.get(this, LocalizedStrings.DIAL)

                Log.i(TAG, "Configured for CALL mode")
            }
        }
    }

    /**
     * ATTENDED_TRANSFER: Load held calls from LinphoneManager
     * Shows all calls that are currently on hold for attended transfer
     * ANR_FIX: Uses async version to avoid blocking main thread
     * */
    private fun loadHeldCalls() {
        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)

            // ANR_FIX: Use async version to avoid blocking main thread
            linphoneManager.getHeldCallsAsync { calls ->
                Log.i(TAG, " [loadHeldCalls] Found ${calls.size} held call(s)")

                heldCalls.clear()
                heldCalls.addAll(calls)
                heldCallsAdapter.notifyDataSetChanged()

                if (calls.isEmpty()) {
                    currentCallsStatus.text = LocalizedStrings.get(applicationContext, LocalizedStrings.NO_CALLS_ON_HOLD)
                    currentCallsStatus.visibility = View.VISIBLE
                    heldCallsList.visibility = View.GONE
                } else {
                    currentCallsStatus.visibility = View.GONE
                    heldCallsList.visibility = View.VISIBLE
                }
            }

        } catch (e: Exception) {
            Log.e(TAG, " [loadHeldCalls] Error: ${e.message}", e)
            currentCallsStatus.text = LocalizedStrings.get(applicationContext, LocalizedStrings.ERROR_LOADING_CALLS)
            currentCallsStatus.visibility = View.VISIBLE
            heldCallsList.visibility = View.GONE
        }
    }

    /**
     * ATTENDED_TRANSFER: Handle tap on a held call
     * Shows confirmation dialog and executes attended transfer
     * */
    private fun onHeldCallSelected(heldCall: LinphoneManager.HeldCallInfo) {
        Log.i(TAG, " [onHeldCallSelected] Selected held call: ${heldCall.displayName} (${heldCall.number})")

        AlertDialog.Builder(this)
            .setTitle(LocalizedStrings.get(this, LocalizedStrings.ATTENDED_TRANSFER))
            .setMessage("${LocalizedStrings.get(this, LocalizedStrings.TRANSFER)} ${heldCall.displayName} (${heldCall.number})?")
            .setPositiveButton(LocalizedStrings.get(this, LocalizedStrings.TRANSFER)) { _, _ ->
                executeAttendedTransfer(heldCall)
            }
            .setNegativeButton(LocalizedStrings.get(this, LocalizedStrings.CANCEL), null)
            .show()
    }

    /**
     * ATTENDED_TRANSFER: Execute the attended transfer
     * Connects the held call to the currently active call
     * */
    private fun executeAttendedTransfer(heldCall: LinphoneManager.HeldCallInfo) {
        Log.i(TAG, " [executeAttendedTransfer] Executing attended transfer for: ${heldCall.callId}")

        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)
            // FIRE_AND_FORGET: attendedTransfer now returns Unit
            linphoneManager.attendedTransfer(heldCall.callId)
            Log.i(TAG, " [executeAttendedTransfer] Attended transfer initiated")
            android.widget.Toast.makeText(this, LocalizedStrings.get(this, LocalizedStrings.TRANSFER_STARTED), android.widget.Toast.LENGTH_SHORT).show()
            finish()
        } catch (e: Exception) {
            Log.e(TAG, " [executeAttendedTransfer] Exception: ${e.message}", e)
            android.widget.Toast.makeText(this, "${LocalizedStrings.get(this, LocalizedStrings.ERROR_PREFIX)}: ${e.message}", android.widget.Toast.LENGTH_SHORT).show()
        }
    }

    private fun applyTheme() {
        try {
            themeHelper = ThemeHelper(this)
            val colors = themeHelper!!.getColors()
            isDarkTheme = colors.isDark

            // Apply to system bars
            window.statusBarColor = if (mode == MODE_TRANSFER) {
                Color.parseColor("#193760") // Teal for transfer mode header
            } else {
                colors.background
            }
            window.navigationBarColor = colors.background

            WindowCompat.setDecorFitsSystemWindows(window, false)
            val controller = WindowInsetsControllerCompat(window, window.decorView)
            controller.isAppearanceLightStatusBars = mode != MODE_TRANSFER && !colors.isDark
            controller.isAppearanceLightNavigationBars = !colors.isDark

            // Apply background
            dialerRoot.setBackgroundColor(colors.background)
            titleBar.setBackgroundColor(colors.background)
            currentCallsSection.setBackgroundColor(colors.background)

            // Apply text colors
            title.setTextColor(Color.parseColor("#193760")) // Teal accent
            currentCallsLabel.setTextColor(colors.textPrimary)
            currentCallsStatus.setTextColor(colors.textSecondary)
            emptyMessage.setTextColor(colors.textSecondary)

            // Update chip colors for theme
            updateChipSelection()

            // Apply search input colors
            searchInput.setTextColor(colors.textPrimary)
            searchInput.setHintTextColor(colors.textSecondary)

            // Apply icon tints
            backButton.setColorFilter(colors.iconTint)
            clearButton.setColorFilter(colors.iconTint)

            // Apply numpad colors
            numpadContainer.setBackgroundColor(colors.backgroundSecondary)
            numpadDisplay.setTextColor(colors.textPrimary)
            numpadDisplay.setHintTextColor(colors.textSecondary)

            // Apply numpad button colors
            applyNumpadButtonColors(colors.textPrimary)

            Log.i(TAG, "Theme applied: ${if (isDarkTheme) "dark" else "light"}")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to apply theme: ${e.message}", e)
        }
    }

    private fun applyNumpadButtonColors(textColor: Int) {
        listOf(
            R.id.btn_0, R.id.btn_1, R.id.btn_2, R.id.btn_3, R.id.btn_4,
            R.id.btn_5, R.id.btn_6, R.id.btn_7, R.id.btn_8, R.id.btn_9,
            R.id.btn_star, R.id.btn_hash
        ).forEach { id ->
            findViewById<Button>(id)?.setTextColor(textColor)
        }
    }

    private fun onSearchQueryChanged(query: String) {
        clearButton.visibility = if (query.isNotEmpty()) View.VISIBLE else View.GONE

        // For lines and users, search even with empty query (show all)
        if (query.length >= 2 || (query.isEmpty() && (selectedSource == "lines" || selectedSource == "users"))) {
            performSearch(query)
        } else if (selectedSource == "lines" || selectedSource == "users") {
            // Still searching in lines/users but query is 1 char - show all
            performSearch("")
        } else {
            clearResults()
        }
    }

    private fun clearResults() {
        groupedContacts.clear()
        groupedAdapter.notifyDataSetChanged()
        emptyMessage.text = LocalizedStrings.get(this, LocalizedStrings.TYPE_TO_SEARCH)
        emptyMessage.visibility = View.VISIBLE
        contactsList.visibility = View.GONE
    }

    private fun performSearch(query: String) {
        // Determine the actual source to use
        // When "lines" chip is selected, use the subtab (lines or departments)
        val actualSource = if (selectedSource == "lines") {
            selectedLinesSubtab  // "lines" or "departments"
        } else {
            selectedSource
        }

        Log.i(TAG, "Searching for: $query (source: $actualSource)")

        loadingIndicator.visibility = View.VISIBLE
        emptyMessage.visibility = View.GONE

        contactsApiClient.searchContactsWithSource(query, actualSource) { results ->
            runOnUiThread {
                displaySearchResults(results)
            }
        }
    }

    private fun displaySearchResults(results: List<ContactsApiClient.ContactResult>) {
        Log.i(TAG, "Displaying ${results.size} results")

        groupedContacts.clear()

        // Group contacts by name + source (API or device)
        // Key = "name|source" to keep API and device contacts separate
        val groupMap = mutableMapOf<String, MutableList<ContactsApiClient.ContactResult>>()

        for (result in results) {
            // Filter out empty or "null" numbers
            val number = result.number
            if (number.isNotEmpty() && number != "null") {
                val key = "${result.name}|${result.source}"
                if (!groupMap.containsKey(key)) {
                    groupMap[key] = mutableListOf()
                }
                groupMap[key]!!.add(result)
            }
        }

        // Convert groups to GroupedContact list
        val groupedList = groupMap.map { (key, contacts) ->
            val name = key.substringBefore("|")
            val source = key.substringAfter("|")
            val isDevice = source == "device"
            val numbers = contacts.map { PhoneNumber(it.number, it.numberType) }

            GroupedContact(
                name = name,
                initials = getInitials(name),
                numbers = numbers,
                isDeviceContact = isDevice,
                showLetterIndex = false,  // Set below
                letterIndex = ""
            )
        }.sortedBy { it.name.lowercase() }

        // Set letter indexes
        var lastLetter = ""
        for (contact in groupedList) {
            val firstLetter = contact.name.firstOrNull()?.uppercase() ?: "#"
            val showLetter = firstLetter != lastLetter
            lastLetter = firstLetter

            groupedContacts.add(contact.copy(
                showLetterIndex = showLetter,
                letterIndex = firstLetter
            ))
        }

        loadingIndicator.visibility = View.GONE

        if (groupedContacts.isEmpty()) {
            emptyMessage.text = LocalizedStrings.get(this, LocalizedStrings.NO_CONTACTS_FOUND)
            emptyMessage.visibility = View.VISIBLE
            contactsList.visibility = View.GONE
        } else {
            emptyMessage.visibility = View.GONE
            contactsList.visibility = View.VISIBLE
        }

        groupedAdapter.notifyDataSetChanged()
    }

    private fun getInitials(name: String): String {
        val parts = name.trim().split(" ").filter { it.isNotEmpty() }
        return when {
            parts.size >= 2 -> "${parts[0].first().uppercase()}${parts[1].first().uppercase()}"
            parts.size == 1 && parts[0].length >= 2 -> parts[0].take(2).uppercase()
            parts.size == 1 -> parts[0].first().uppercase().toString()
            else -> "?"
        }
    }

    private fun onContactSelected(contact: ContactItem) {
        Log.i(TAG, "Contact selected: ${contact.name} - ${contact.number}")

        if (mode == MODE_TRANSFER) {
            confirmAndTransfer(contact.name, contact.number)
        } else {
            executeCall(contact.name, contact.number)
        }
    }

    /**
     * GROUPED_CONTACTS: Handle tap on a grouped contact
     * If single number, call directly. If multiple, show dialog.
     */
    private fun onGroupedContactSelected(contact: GroupedContact) {
        Log.i(TAG, "Grouped contact selected: ${contact.name} with ${contact.numbers.size} numbers")

        if (contact.numbers.size == 1) {
            // Single number - call directly
            val number = contact.numbers[0].number
            if (mode == MODE_TRANSFER) {
                confirmAndTransfer(contact.name, number)
            } else {
                executeCall(contact.name, number)
            }
        } else {
            // Multiple numbers - show dialog
            showNumbersDialog(contact)
        }
    }

    /**
     * GROUPED_CONTACTS: Show dialog with list of phone numbers for a contact
     */
    private fun showNumbersDialog(contact: GroupedContact) {
        val dialogView = LayoutInflater.from(this).inflate(R.layout.dialog_phone_numbers, null)
        val recyclerView = dialogView.findViewById<RecyclerView>(R.id.numbers_list)

        // Use theme-appropriate dialog style
        val dialogTheme = if (themeHelper?.isDarkTheme() == true) {
            androidx.appcompat.R.style.Theme_AppCompat_Dialog_Alert
        } else {
            androidx.appcompat.R.style.Theme_AppCompat_Light_Dialog_Alert
        }

        val dialog = AlertDialog.Builder(this, dialogTheme)
            .setTitle(contact.name)
            .setView(dialogView)
            .setNegativeButton(LocalizedStrings.get(this, LocalizedStrings.CANCEL), null)
            .create()

        // Setup RecyclerView with numbers
        recyclerView.layoutManager = LinearLayoutManager(this)
        recyclerView.adapter = PhoneNumbersAdapter(contact.numbers) { phoneNumber ->
            dialog.dismiss()
            if (mode == MODE_TRANSFER) {
                confirmAndTransfer(contact.name, phoneNumber.number)
            } else {
                executeCall(contact.name, phoneNumber.number)
            }
        }

        dialog.show()
    }

    /**
     * GROUPED_CONTACTS: Adapter for phone numbers dialog
     */
    inner class PhoneNumbersAdapter(
        private val numbers: List<PhoneNumber>,
        private val onItemClick: (PhoneNumber) -> Unit
    ) : RecyclerView.Adapter<PhoneNumbersAdapter.ViewHolder>() {

        inner class ViewHolder(view: View) : RecyclerView.ViewHolder(view) {
            val phoneNumber: TextView = view.findViewById(R.id.phone_number)
            val phoneDescription: TextView = view.findViewById(R.id.phone_description)
            val callButton: ImageView = view.findViewById(R.id.call_button)

            init {
                view.setOnClickListener {
                    val position = adapterPosition
                    if (position != RecyclerView.NO_POSITION) {
                        onItemClick(numbers[position])
                    }
                }
                callButton.setOnClickListener {
                    val position = adapterPosition
                    if (position != RecyclerView.NO_POSITION) {
                        onItemClick(numbers[position])
                    }
                }
            }
        }

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): ViewHolder {
            val view = LayoutInflater.from(parent.context)
                .inflate(R.layout.dialog_phone_number_item, parent, false)
            return ViewHolder(view)
        }

        override fun onBindViewHolder(holder: ViewHolder, position: Int) {
            val item = numbers[position]

            // Layout: phoneDescription is on TOP (large 16sp), phoneNumber is BELOW (small 13sp)
            val desc = item.description
            if (desc.isNullOrEmpty() || desc == "null") {
                // No type - show only number as primary (in the top field)
                holder.phoneDescription.text = item.number
                holder.phoneDescription.visibility = View.VISIBLE
                holder.phoneNumber.visibility = View.GONE
            } else {
                // Type on top (phoneDescription), number below (phoneNumber)
                holder.phoneDescription.text = desc
                holder.phoneDescription.visibility = View.VISIBLE
                holder.phoneNumber.text = item.number
                holder.phoneNumber.visibility = View.VISIBLE
            }

            // Apply colors based on theme - fix dark mode visibility
            val isDark = themeHelper?.isDarkTheme() ?: false
            if (isDark) {
                // Dark theme: white for primary (top), light gray for secondary (bottom)
                holder.phoneDescription.setTextColor(Color.WHITE)
                holder.phoneNumber.setTextColor(Color.parseColor("#AAAAAA"))
            } else {
                // Light theme: black for primary (top), dark gray for secondary (bottom)
                holder.phoneDescription.setTextColor(Color.BLACK)
                holder.phoneNumber.setTextColor(Color.parseColor("#666666"))
            }
            holder.callButton.setColorFilter(Color.parseColor("#193760"))
        }

        override fun getItemCount() = numbers.size
    }

    private fun confirmAndTransfer(name: String, number: String) {
        AlertDialog.Builder(this)
            .setTitle(LocalizedStrings.get(this, LocalizedStrings.TRANSFER_CALL))
            .setMessage("${LocalizedStrings.get(this, LocalizedStrings.TRANSFER)} $name ($number)?")
            .setPositiveButton(LocalizedStrings.get(this, LocalizedStrings.TRANSFER)) { _, _ ->
                executeAction(name, number)
            }
            .setNegativeButton(LocalizedStrings.get(this, LocalizedStrings.CANCEL), null)
            .show()
    }

    /**
     * ANR_FIX_2: Removed finish() call - FLAG_ACTIVITY_CLEAR_TOP already handles the backstack.
     * Note: Removed finish() call - calling finish() while transitioning causes
     * FocusEvent ANR because the activity can't respond to focus loss events.
     */
    private fun executeCall(name: String, number: String) {
        Log.i(TAG, " [executeCall] Calling: $name ($number)")
        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)
            // FIRE_AND_FORGET: makeCall now returns Unit
            linphoneManager.makeCall(number)
            Log.i(TAG, " [executeCall] Call initiated - going to CallActivity immediately")
            // IMMEDIATE_CALLACTIVITY: Go to CallActivity immediately when call starts
            // CallActivity will handle errors and display updates
            val callActivityIntent = android.content.Intent(this@DialerActivity, CallActivity::class.java).apply {
                putExtra("name", name)
                putExtra("number", number)
                putExtra("is_active", true)
                putExtra("is_outgoing", true)
                // ANR_FIX_9: Use original flags - NO finish() call
                // DialerActivity stays in background and responds to FocusEvent
                // This matches the working backup version that had no ANR
                flags = android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            startActivity(callActivityIntent)
        } catch (e: Exception) {
            Log.e(TAG, " [executeCall] Failed to make call: ${e.message}", e)
            android.widget.Toast.makeText(this, "${LocalizedStrings.get(this, LocalizedStrings.ERROR_PREFIX)}: ${e.message}", android.widget.Toast.LENGTH_SHORT).show()
        }
    }

    /**
     * HANGUP_BUTTON: Load initial contacts state
     * Shows empty state message when search is empty
     * */
    private fun loadContacts() {
        groupedContacts.clear()
        groupedAdapter.notifyDataSetChanged()
        emptyMessage.text = LocalizedStrings.get(this, LocalizedStrings.TYPE_TO_SEARCH)
        emptyMessage.visibility = View.VISIBLE
        contactsList.visibility = View.GONE
    }

    /**
     * HANGUP_BUTTON: Restore the dialer UI after call ends
     * Resets FAB to numpad button and shows contacts
     * */
    private fun restoreDialerUI() {
        isCallInProgress = false
        loadingIndicator.visibility = View.GONE
        emptyMessage.visibility = View.GONE
        emptyMessage.setTextColor(if (isDarkTheme) Color.WHITE else Color.parseColor("#333333"))
        searchInput.isEnabled = true
        contactsList.visibility = View.VISIBLE

        // Restore FAB to numpad button
        fabNumpad.setImageResource(R.drawable.numpad)
        fabNumpad.backgroundTintList = android.content.res.ColorStateList.valueOf(
            if (isDarkTheme) Color.parseColor("#424242") else Color.parseColor("#E0E0E0")
        )
        fabNumpad.imageTintList = android.content.res.ColorStateList.valueOf(
            if (isDarkTheme) Color.WHITE else Color.parseColor("#333333")
        )
        fabNumpad.setOnClickListener { showNumpad() }
        fabNumpad.visibility = View.VISIBLE
        fabNumpad.isEnabled = true

        // Reload contacts if search is empty
        if (searchInput.text.isNullOrEmpty()) {
            loadContacts()
        }
    }

    private fun executeAction(name: String, number: String) {
        if (mode == MODE_TRANSFER) {
            executeTransfer(number)
        } else {
            executeCall(name, number)
        }
    }

    private fun executeTransfer(targetNumber: String) {
        Log.i(TAG, "Transferring to: $targetNumber")

        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)
            // FIRE_AND_FORGET: transferCall now returns Unit
            linphoneManager.transferCall(targetNumber)
            Log.i(TAG, "Transfer initiated successfully")
            android.widget.Toast.makeText(this, LocalizedStrings.get(this, LocalizedStrings.TRANSFER_STARTED), android.widget.Toast.LENGTH_SHORT).show()
            finish()
        } catch (e: Exception) {
            Log.e(TAG, "Transfer error: ${e.message}", e)
            android.widget.Toast.makeText(this, "${LocalizedStrings.get(this, LocalizedStrings.ERROR_PREFIX)}: ${e.message}", android.widget.Toast.LENGTH_SHORT).show()
        }
    }

    override fun onBackPressed() {
        if (numpadOverlay.visibility == View.VISIBLE) {
            hideNumpad()
        } else if (isCallInProgress) {
            // MULTI_CALL_FIX: If call is in progress, hang up the outgoing call
            Log.i(TAG, " Back pressed during call - hanging up outgoing call")
            try {
                val linphoneManager = LinphoneManager.getInstance(applicationContext)
                linphoneManager.terminateCall()
            } catch (e: Exception) {
                Log.e(TAG, "Failed to hangup call: ${e.message}", e)
            }
            restoreDialerUI()
        } else {
            // BACK_TO_CALLACTIVITY: If there's an active call, go back to CallActivity
            // ANR_FIX: Use async version to avoid blocking main thread
            try {
                val linphoneManager = LinphoneManager.getInstance(applicationContext)

                linphoneManager.getCallsCountAsync { callsCount ->
                    if (callsCount > 0) {
                        Log.i(TAG, " Back pressed with $callsCount active call(s) - returning to CallActivity")
                        val callActivityIntent = android.content.Intent(this@DialerActivity, CallActivity::class.java).apply {
                            // ANR_FIX_9: Use original flags - NO finish() call
                            flags = android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
                        }
                        startActivity(callActivityIntent)
                    } else {
                        Log.i(TAG, " Back pressed with no active call - normal back")
                        finish()
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, "Error checking active calls: ${e.message}", e)
                finish()
            }
        }
    }

    // ========================================================================
    // Data classes and Adapter
    // ========================================================================

    // Single phone number with description
    data class PhoneNumber(
        val number: String,
        val description: String  // "Mobile", "Home", "Work", etc.
    )

    // Grouped contact with multiple numbers
    data class GroupedContact(
        val name: String,
        val initials: String,
        val numbers: List<PhoneNumber>,
        val isDeviceContact: Boolean,  // true = from phone book, false = from API
        val showLetterIndex: Boolean,
        val letterIndex: String
    )

    // Legacy ContactItem for compatibility
    data class ContactItem(
        val name: String,
        val number: String,
        val initials: String,
        val showLetterIndex: Boolean,
        val letterIndex: String
    )

    inner class ContactsAdapter(
        private val items: List<ContactItem>,
        private val onItemClick: (ContactItem) -> Unit
    ) : RecyclerView.Adapter<ContactsAdapter.ViewHolder>() {

        inner class ViewHolder(view: View) : RecyclerView.ViewHolder(view) {
            val letterIndex: TextView = view.findViewById(R.id.letter_index)
            val avatarBackground: View = view.findViewById(R.id.avatar_background)
            val avatarInitials: TextView = view.findViewById(R.id.avatar_initials)
            val contactName: TextView = view.findViewById(R.id.contact_name)
            val contactNumber: TextView = view.findViewById(R.id.contact_number)

            init {
                Log.d(TAG, " ViewHolder init - setting click listener")
                view.setOnClickListener {
                    Log.d(TAG, " Click detected! position=$adapterPosition, itemCount=${items.size}")
                    val position = adapterPosition
                    if (position != RecyclerView.NO_POSITION && position < items.size) {
                        Log.d(TAG, " Calling onItemClick for: ${items[position].name}")
                        onItemClick(items[position])
                    } else {
                        Log.w(TAG, " Invalid position: $position, items.size=${items.size}")
                    }
                }
            }
        }

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): ViewHolder {
            val view = LayoutInflater.from(parent.context)
                .inflate(R.layout.dialer_contact_item, parent, false)
            return ViewHolder(view)
        }

        override fun onBindViewHolder(holder: ViewHolder, position: Int) {
            val contact = items[position]

            // Letter index
            if (contact.showLetterIndex) {
                holder.letterIndex.text = contact.letterIndex
                holder.letterIndex.visibility = View.VISIBLE
            } else {
                holder.letterIndex.visibility = View.INVISIBLE
            }

            // Avatar initials
            holder.avatarInitials.text = contact.initials

            // Contact name and number
            holder.contactName.text = contact.name
            holder.contactNumber.text = contact.number

            // Apply theme colors
            try {
                val helper = themeHelper ?: return
                val colors = helper.getColors()
                holder.contactName.setTextColor(colors.textPrimary)
                holder.contactNumber.setTextColor(colors.textSecondary)
                holder.letterIndex.setTextColor(
                    if (isDarkTheme) Color.parseColor("#616161")
                    else Color.parseColor("#BDBDBD")
                )

                // Avatar colors
                val avatarBg = holder.avatarBackground.background as? GradientDrawable
                avatarBg?.setColor(
                    if (isDarkTheme) Color.parseColor("#1E3A38")
                    else Color.parseColor("#E0F2F1")
                )
                holder.avatarInitials.setTextColor(
                    if (isDarkTheme) Color.parseColor("#4DB6AC")
                    else Color.parseColor("#193760")
                )
            } catch (e: Exception) {
                // Ignore theme errors
            }
        }

        override fun getItemCount() = items.size
    }

    /**
     * GROUPED_CONTACTS: Adapter for grouped contacts list
     * Shows contacts grouped by name with multiple numbers
     */
    inner class GroupedContactsAdapter(
        private val items: List<GroupedContact>,
        private val onItemClick: (GroupedContact) -> Unit
    ) : RecyclerView.Adapter<GroupedContactsAdapter.ViewHolder>() {

        inner class ViewHolder(view: View) : RecyclerView.ViewHolder(view) {
            val letterIndex: TextView = view.findViewById(R.id.letter_index)
            val deviceContactIcon: ImageView = view.findViewById(R.id.device_contact_icon)
            val avatarBackground: View = view.findViewById(R.id.avatar_background)
            val avatarInitials: TextView = view.findViewById(R.id.avatar_initials)
            val contactName: TextView = view.findViewById(R.id.contact_name)
            val contactNumber: TextView = view.findViewById(R.id.contact_number)
            val numberCount: TextView = view.findViewById(R.id.number_count)
            val arrowIndicator: ImageView = view.findViewById(R.id.arrow_indicator)

            init {
                view.setOnClickListener {
                    val position = adapterPosition
                    if (position != RecyclerView.NO_POSITION && position < items.size) {
                        onItemClick(items[position])
                    }
                }
            }
        }

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): ViewHolder {
            val view = LayoutInflater.from(parent.context)
                .inflate(R.layout.dialer_contact_item, parent, false)
            return ViewHolder(view)
        }

        override fun onBindViewHolder(holder: ViewHolder, position: Int) {
            val contact = items[position]

            // Letter index
            if (contact.showLetterIndex) {
                holder.letterIndex.text = contact.letterIndex
                holder.letterIndex.visibility = View.VISIBLE
            } else {
                holder.letterIndex.visibility = View.INVISIBLE
            }

            // Device contact icon (phone icon for contacts from phone book)
            holder.deviceContactIcon.visibility = if (contact.isDeviceContact) View.VISIBLE else View.GONE

            // Avatar initials
            holder.avatarInitials.text = contact.initials

            // Contact name
            holder.contactName.text = contact.name

            // Show phone number if only one, otherwise hide
            if (contact.numbers.size == 1) {
                holder.contactNumber.text = contact.numbers[0].number
                holder.contactNumber.visibility = View.VISIBLE
                holder.numberCount.visibility = View.GONE
                holder.arrowIndicator.visibility = View.GONE
            } else {
                holder.contactNumber.visibility = View.GONE
                holder.numberCount.text = contact.numbers.size.toString()
                holder.numberCount.visibility = View.VISIBLE
                holder.arrowIndicator.visibility = View.VISIBLE
            }

            // Apply theme colors
            try {
                val helper = themeHelper ?: return
                val colors = helper.getColors()
                holder.contactName.setTextColor(colors.textPrimary)
                holder.contactNumber.setTextColor(colors.textSecondary)
                holder.letterIndex.setTextColor(
                    if (isDarkTheme) Color.parseColor("#616161")
                    else Color.parseColor("#BDBDBD")
                )

                // Device icon background (white circle for badge)
                val iconBg = holder.deviceContactIcon.background as? GradientDrawable
                iconBg?.setColor(if (isDarkTheme) Color.parseColor("#303030") else Color.WHITE)

                // Avatar colors
                val avatarBg = holder.avatarBackground.background as? GradientDrawable
                avatarBg?.setColor(
                    if (isDarkTheme) Color.parseColor("#1E3A38")
                    else Color.parseColor("#E0F2F1")
                )
                holder.avatarInitials.setTextColor(
                    if (isDarkTheme) Color.parseColor("#4DB6AC")
                    else Color.parseColor("#193760")
                )
            } catch (e: Exception) {
                // Ignore theme errors
            }
        }

        override fun getItemCount() = items.size
    }

    /**
     * ATTENDED_TRANSFER: Adapter for held calls list
     * Shows calls on hold that can be used for attended transfer
     * */
    inner class HeldCallsAdapter(
        private val items: List<LinphoneManager.HeldCallInfo>,
        private val onItemClick: (LinphoneManager.HeldCallInfo) -> Unit
    ) : RecyclerView.Adapter<HeldCallsAdapter.ViewHolder>() {

        inner class ViewHolder(view: View) : RecyclerView.ViewHolder(view) {
            val heldCallIcon: ImageView = view.findViewById(R.id.held_call_icon)
            val heldCallName: TextView = view.findViewById(R.id.held_call_name)
            val heldCallNumber: TextView = view.findViewById(R.id.held_call_number)
            val heldCallStatus: TextView = view.findViewById(R.id.held_call_status)
            val transferButton: ImageView = view.findViewById(R.id.transfer_to_button)

            init {
                // Clicking anywhere on the row triggers transfer
                view.setOnClickListener {
                    val position = adapterPosition
                    if (position != RecyclerView.NO_POSITION) {
                        onItemClick(items[position])
                    }
                }
                // Transfer button also triggers transfer
                transferButton.setOnClickListener {
                    val position = adapterPosition
                    if (position != RecyclerView.NO_POSITION) {
                        onItemClick(items[position])
                    }
                }
            }
        }

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): ViewHolder {
            val view = LayoutInflater.from(parent.context)
                .inflate(R.layout.dialer_held_call_item, parent, false)
            return ViewHolder(view)
        }

        override fun onBindViewHolder(holder: ViewHolder, position: Int) {
            val heldCall = items[position]

            holder.heldCallName.text = heldCall.displayName
            holder.heldCallNumber.text = heldCall.number

            // Format duration as MM:SS
            val minutes = heldCall.duration / 60
            val seconds = heldCall.duration % 60
            holder.heldCallStatus.text = "${LocalizedStrings.get(this@DialerActivity, LocalizedStrings.ON_HOLD)} - ${String.format("%02d:%02d", minutes, seconds)}" // Apply theme colors
            try {
                val helper = themeHelper ?: return
                val colors = helper.getColors()
                holder.heldCallName.setTextColor(colors.textPrimary)
                holder.heldCallNumber.setTextColor(colors.textSecondary)
            } catch (e: Exception) {
                // Ignore theme errors
            }
        }

        override fun getItemCount() = items.size
    }
}
