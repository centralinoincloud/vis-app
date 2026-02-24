package it.duemilanet.visx

import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.util.Log
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView

/**
 * CALLS_LIST: Activity to display all current calls with their status
 *
 * Features:
 * - Shows all calls (active and paused) with status indicator
 * - Tap on paused call to switch to it (current call goes on hold)
 * - Conference button (merge icon) appears when 2+ calls
 * - Header shows current active call info
 *
 * */
class CallsListActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "CallsListActivity" }

    // UI elements
    private lateinit var backButton: ImageView
    private lateinit var titleText: TextView
    private lateinit var conferenceButton: ImageView
    private lateinit var callsList: RecyclerView
    private lateinit var emptyMessage: TextView
    private lateinit var headerSection: LinearLayout
    private lateinit var headerCallerName: TextView
    private lateinit var headerCallStatus: TextView

    // Data
    private val calls = mutableListOf<LinphoneManager.CallInfo>()
    private lateinit var adapter: CallsListAdapter

    // Theme
    private var themeHelper: ThemeHelper? = null
    private var isDarkTheme: Boolean = false

    // ANR_FIX_4: Prevent multiple clicks during navigation
    // Double-click on list items caused FocusEvent ANR (see 4.txt at 10:32:09)
    private var isNavigating = false

    // CALL_STATE_REFRESH: Receiver to refresh list when call ends
    // Only listens for CALL_ENDED (not CALL_CONNECTED to avoid ANR - see ANR_FIX_3)
    //
    // ANR_FIX_3: Don't call loadCalls() on CALL_CONNECTED broadcast.
    // When CALL_CONNECTED fires, the audio thread is configuring the stream and holds
    // the Linphone Core lock. Calling getAllCalls()/hasActiveConference() from the
    // main thread causes a deadlock (main thread waits for lock, audio thread blocks).
    private val loadCallsRunnable = Runnable { loadCalls() }
    private val handler = android.os.Handler(android.os.Looper.getMainLooper())

    private val callStateReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: android.content.Context?, intent: android.content.Intent?) {
            val action = intent?.action ?: return
            Log.i(TAG, " Received broadcast: $action")

            // ANR_FIX_3: Only refresh on CALL_ENDED, skip CALL_CONNECTED
            // CALL_CONNECTED triggers during audio setup which holds Core lock
            if (action == "it.duemilanet.visx.CALL_ENDED") {
                // Use debounce to avoid multiple rapid refreshes
                handler.removeCallbacks(loadCallsRunnable)
                handler.postDelayed(loadCallsRunnable, 300)
            }
            // For CALL_CONNECTED, don't refresh - the list was already populated
        }
    }
    private var isReceiverRegistered = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_calls_list)

        // Lock rotation to portrait on phones, allow on tablets (>=600dp)
        val isTablet = resources.configuration.smallestScreenWidthDp >= 600
        if (!isTablet) {
            requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        }

        Log.i(TAG, " CallsListActivity created")

        initViews()
        setupListeners()
        applyTheme()
        loadCalls()
        registerCallStateReceiver()
    }

    override fun onDestroy() {
        super.onDestroy()
        // ANR_FIX_3: Clean up pending callbacks to prevent memory leaks
        handler.removeCallbacks(loadCallsRunnable)
        unregisterCallStateReceiver()
    }

    private fun registerCallStateReceiver() {
        try {
            // SWITCH_FIX: Only listen for CALL_ENDED to refresh the list when a call ends
            // CALL_RESUMED is not needed since we navigate to CallActivity immediately
val filter = android.content.IntentFilter().apply {
                addAction("it.duemilanet.visx.CALL_CONNECTED")
                addAction("it.duemilanet.visx.CALL_ENDED")
            }
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(callStateReceiver, filter, android.content.Context.RECEIVER_NOT_EXPORTED)
            } else {
                registerReceiver(callStateReceiver, filter)
            }
            isReceiverRegistered = true
            Log.i(TAG, " Call state receiver registered")
        } catch (e: Exception) {
            Log.e(TAG, " Failed to register receiver: ${e.message}", e)
        }
    }

    private fun unregisterCallStateReceiver() {
        try {
            if (isReceiverRegistered) {
                unregisterReceiver(callStateReceiver)
                isReceiverRegistered = false
                Log.i(TAG, " Call state receiver unregistered")
            }
        } catch (e: Exception) {
            Log.e(TAG, " Failed to unregister receiver: ${e.message}", e)
        }
    }

    override fun onResume() {
        super.onResume()
        // ANR_FIX_4: Reset navigation flag when returning to this activity
        isNavigating = false
        loadCalls() // Refresh on resume
    }

    private fun initViews() {
        backButton = findViewById(R.id.back_button)
        titleText = findViewById(R.id.title)
        conferenceButton = findViewById(R.id.conference_button)
        callsList = findViewById(R.id.calls_list)
        emptyMessage = findViewById(R.id.empty_message)
        headerSection = findViewById(R.id.header_section)
        headerCallerName = findViewById(R.id.header_caller_name)
        headerCallStatus = findViewById(R.id.header_call_status)

        // Setup RecyclerView
        adapter = CallsListAdapter(
            calls,
            onItemClick = { callInfo -> onCallSelected(callInfo) },
            onTransferClick = { callInfo -> onTransferCall(callInfo) }
        )
        callsList.layoutManager = LinearLayoutManager(this)
        callsList.adapter = adapter

        // LOCALIZATION: Set texts programmatically
        titleText.text = LocalizedStrings.get(this, LocalizedStrings.CALLS_LIST_TITLE)
        emptyMessage.text = LocalizedStrings.get(this, LocalizedStrings.NO_ACTIVE_CALL)

        Log.i(TAG, "UI initialized")
    }

    private fun setupListeners() {
        backButton.setOnClickListener {
            // ANR_FIX_4: Ignore clicks while navigating
            if (isNavigating) {
                Log.w(TAG, " Ignoring back click - navigation already in progress")
                return@setOnClickListener
            }

            // CONFERENCE_NAV_FIX: Always go to CallActivity if we have calls in our list
            // Use calls.size instead of getCallsCount() as it's more reliable
            // ANR_FIX: Use getInstanceOrNull() to avoid blocking
            // ANR_FIX_2: Removed finish() after startActivity - causes FocusEvent ANR
            try {
                Log.i(TAG, " Back pressed - calls in list: ${calls.size}")

                // If we have calls in our local list, navigate to CallActivity
                if (calls.isNotEmpty()) {
                    Log.i(TAG, " Navigating to CallActivity (${calls.size} calls in list)")
                    isNavigating = true  // ANR_FIX_4
                    val callIntent = android.content.Intent(this, CallActivity::class.java).apply {
                        // ANR_FIX_9: Use original flags - NO finish() call
                        flags = android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
                        putExtra("is_active", true)
                    }
                    val activeCall = calls.find { it.isActive } ?: calls.firstOrNull()
                    if (activeCall != null) {
                        callIntent.putExtra("caller_name", activeCall.displayName)
                        callIntent.putExtra("caller_number", activeCall.number)
                    }
                    startActivity(callIntent)
                } else {
                    // ANR_FIX: Use async version to avoid blocking main thread
                    val linphoneManager = LinphoneManager.getInstanceOrNull()
                    if (linphoneManager == null) {
                        Log.i(TAG, " LinphoneManager null, finishing")
                        finish()
                        return@setOnClickListener
                    }

                    linphoneManager.getCallsCountAsync { callsCount ->
                        Log.i(TAG, " No calls in list, checking LinphoneManager: $callsCount calls")

                        if (callsCount > 0) {
                            Log.i(TAG, " LinphoneManager has calls, navigating to CallActivity")
                            isNavigating = true  // ANR_FIX_4
                            val callIntent = android.content.Intent(this, CallActivity::class.java).apply {
                                // ANR_FIX_9: Use original flags - NO finish() call
                                flags = android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
                                putExtra("is_active", true)
                            }
                            startActivity(callIntent)
                        } else {
                            // No calls anywhere - safe to finish
                            finish()
                        }
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, " Error navigating back: ${e.message}", e)
                finish() // Safe to finish on error
            }
        }

        conferenceButton.setOnClickListener {
            startConference()
        }
    }

    private fun applyTheme() {
        try {
            themeHelper = ThemeHelper(this)
            val colors = themeHelper!!.getColors()
            isDarkTheme = themeHelper!!.getCurrentTheme() == "dark" // Apply background
            findViewById<View>(R.id.calls_list_root).setBackgroundColor(colors.background)

            // Title bar
            titleText.setTextColor(Color.parseColor("#193760"))

            // Header section
            headerCallerName.setTextColor(Color.WHITE)
            headerCallStatus.setTextColor(Color.WHITE)

        } catch (e: Exception) {
            Log.e(TAG, "Theme error: ${e.message}")
        }
    }

    /**
     * Load current calls from LinphoneManager and update UI.
     *
     * ANR_FIX: Uses async versions of getAllCalls() and hasActiveConference()
     * to avoid blocking main thread when Core thread is busy.
     * See 4.txt ANR at 18:40:14 - caused by sync access during call setup.
     */
    private fun loadCalls() {
        try {
            val linphoneManager = LinphoneManager.getInstanceOrNull()
            if (linphoneManager == null) {
                Log.w(TAG, "️ LinphoneManager not initialized")
                emptyMessage.text = LocalizedStrings.get(applicationContext, LocalizedStrings.LINPHONE_NOT_INITIALIZED)
                emptyMessage.visibility = View.VISIBLE
                callsList.visibility = View.GONE
                conferenceButton.visibility = View.GONE
                headerSection.visibility = View.GONE
                return
            }

            // ANR_FIX: Use async versions to avoid blocking main thread
            linphoneManager.getAllCallsAsync { allCalls ->
                linphoneManager.hasActiveConferenceAsync { hasConference ->
                    Log.i(TAG, " Loaded ${allCalls.size} call(s), Conference active: $hasConference")

                    // Update UI (callback runs on main thread)
                    calls.clear()
                    calls.addAll(allCalls)
                    adapter.notifyDataSetChanged()

                    // Update UI based on calls count
                    if (allCalls.isEmpty()) {
                        emptyMessage.visibility = View.VISIBLE
                        callsList.visibility = View.GONE
                        conferenceButton.visibility = View.GONE
                        headerSection.visibility = View.GONE
                    } else {
                        emptyMessage.visibility = View.GONE
                        callsList.visibility = View.VISIBLE

                        // CONFERENCE: Hide conference button if already in conference
                        val callsInConference = allCalls.count { it.isInConference }
                        conferenceButton.visibility = if (allCalls.size >= 2 && !hasConference) {
                            View.VISIBLE
                        } else {
                            View.GONE
                        }

                        // Update header with conference info or active call
                        if (hasConference) {
                            headerSection.visibility = View.VISIBLE
                            headerCallerName.text = LocalizedStrings.get(applicationContext, LocalizedStrings.CONFERENCE)
                            headerCallStatus.text = "$callsInConference ${LocalizedStrings.get(applicationContext, LocalizedStrings.PARTICIPANTS)}"
                        } else {
                            val activeCall = allCalls.find { it.isActive }
                            if (activeCall != null) {
                                headerSection.visibility = View.VISIBLE
                                headerCallerName.text = activeCall.displayName
                                headerCallStatus.text = activeCall.state
                            } else {
                                val firstCall = allCalls.firstOrNull()
                                if (firstCall != null) {
                                    headerSection.visibility = View.VISIBLE
                                    headerCallerName.text = firstCall.displayName
                                    headerCallStatus.text = firstCall.state
                                } else {
                                    headerSection.visibility = View.GONE
                                }
                            }
                        }
                    }
                }
            }

        } catch (e: Exception) {
            Log.e(TAG, " Error loading calls: ${e.message}", e)
            emptyMessage.text = LocalizedStrings.get(applicationContext, LocalizedStrings.ERROR_LOADING_CALLS)
            emptyMessage.visibility = View.VISIBLE
            callsList.visibility = View.GONE
        }
    }

    /**
     * ANR_FIX: Use getInstanceOrNull() to avoid blocking main thread
     * ANR_FIX_4: Prevent multiple clicks during navigation
     */
    private fun onCallSelected(callInfo: LinphoneManager.CallInfo) {
        // ANR_FIX_4: Ignore clicks while navigating to prevent ANR from double-clicks
        if (isNavigating) {
            Log.w(TAG, "️ Ignoring click - navigation already in progress")
            return
        }

        Log.i(TAG, " Call selected: ${callInfo.displayName} (${callInfo.state})")

        // CONFERENCE: If call is in conference, navigate to CallActivity
if (callInfo.isInConference) {
            Log.i(TAG, "Call is in conference, navigating to CallActivity")
            navigateToCallActivity(callInfo)
            return
        }

        if (callInfo.isActive) {
            // Already active, navigate to CallActivity
            Log.i(TAG, "Call is already active, navigating to CallActivity")
            navigateToCallActivity(callInfo)
            return
        }

        // Switch to this call
        try {
            // ANR_FIX: Use getInstanceOrNull() to avoid blocking main thread
            val linphoneManager = LinphoneManager.getInstanceOrNull()
            if (linphoneManager == null) {
                Log.e(TAG, " LinphoneManager not initialized")
                android.widget.Toast.makeText(this, LocalizedStrings.get(this, LocalizedStrings.LINPHONE_NOT_INITIALIZED), android.widget.Toast.LENGTH_SHORT).show()
                return
            }
            // FIRE_AND_FORGET: switchToCall now returns Unit, always navigate optimistically
            linphoneManager.switchToCall(callInfo.callId)
            Log.i(TAG, " Switching to call: ${callInfo.displayName}")
            // SWITCH_FIX: Navigate to CallActivity immediately after switching
            // This avoids the "Resuming" state sticking in the list
            // The call is being resumed, go directly to call screen
            navigateToCallActivity(callInfo)
        } catch (e: Exception) {
            Log.e(TAG, " Error switching call: ${e.message}", e)
        }
    }

    /**
     * ATTENDED_TRANSFER: Transfer active call to this paused call
     * The transfer button is shown on paused calls - when clicked, transfers the active call to it
     * Performs attended transfer (connects the two parties together)
     *
     */
    private fun onTransferCall(pausedCallInfo: LinphoneManager.CallInfo) {
        Log.i(TAG, " Transfer requested TO paused call: ${pausedCallInfo.displayName}")

        // Find the active call to transfer FROM
        val activeCall = calls.find { it.isActive && !it.isInConference }
        if (activeCall == null) {
            Log.e(TAG, " No active call found for transfer")
            android.widget.Toast.makeText(this, LocalizedStrings.get(this, LocalizedStrings.NO_ACTIVE_CALL_TO_TRANSFER), android.widget.Toast.LENGTH_SHORT).show()
            return
        }

        // Show confirmation dialog (same format as DialerActivity)
        AlertDialog.Builder(this)
            .setTitle(LocalizedStrings.get(this, LocalizedStrings.ATTENDED_TRANSFER))
            .setMessage("${LocalizedStrings.get(this, LocalizedStrings.TRANSFER)} ${pausedCallInfo.displayName} (${pausedCallInfo.number})?")
            .setPositiveButton(LocalizedStrings.get(this, LocalizedStrings.TRANSFER)) { _, _ ->
                executeTransfer(activeCall, pausedCallInfo)
            }
            .setNegativeButton(LocalizedStrings.get(this, LocalizedStrings.CANCEL), null)
            .show()
    }

    /**
     * ATTENDED_TRANSFER: Execute the actual transfer after confirmation
     * */
    private fun executeTransfer(activeCall: LinphoneManager.CallInfo, pausedCallInfo: LinphoneManager.CallInfo) {
        Log.i(TAG, " Transferring active call ${activeCall.displayName} TO ${pausedCallInfo.displayName}")

        try {
            val linphoneManager = LinphoneManager.getInstanceOrNull()
            if (linphoneManager == null) {
                Log.e(TAG, " LinphoneManager not initialized")
                android.widget.Toast.makeText(this, LocalizedStrings.get(this, LocalizedStrings.LINPHONE_NOT_INITIALIZED), android.widget.Toast.LENGTH_SHORT).show()
                return
            }

            // FIRE_AND_FORGET: transferCallToCall now returns Unit
            // Perform attended transfer: active call transfers to this paused call
            linphoneManager.transferCallToCall(activeCall.callId, pausedCallInfo.callId)
            Log.i(TAG, " Transfer initiated")
            android.widget.Toast.makeText(this, LocalizedStrings.get(this, LocalizedStrings.TRANSFER_STARTED), android.widget.Toast.LENGTH_SHORT).show()
            // Close this activity and go back to call screen or main
            finish()
        } catch (e: Exception) {
            Log.e(TAG, " Error during transfer: ${e.message}", e)
            android.widget.Toast.makeText(this, "${LocalizedStrings.get(this, LocalizedStrings.ERROR_PREFIX)}: ${e.message}", android.widget.Toast.LENGTH_SHORT).show()
        }
    }

    /**
     * Navigate to CallActivity with call info
     * Helper function to avoid code duplication
     *
     * ANR_FIX_2: Removed finish() call - FLAG_ACTIVITY_CLEAR_TOP already handles the backstack.
     * Calling finish() while the activity is transitioning caused FocusEvent ANR because
     * the activity couldn't respond to focus loss events during destruction.
     * Note: Uses isNavigating flag to prevent double navigation which causes ANR.
     * CallActivity has launchMode="singleTask" in manifest, which handles:
     * - Bringing the activity to front if it exists
     * - Calling onNewIntent on the existing instance
     * - Clearing activities above it automatically
     */
    private fun navigateToCallActivity(callInfo: LinphoneManager.CallInfo) {
        // ANR_FIX_4: Set flag before navigation to prevent double-clicks
        isNavigating = true

        val callIntent = android.content.Intent(this, CallActivity::class.java).apply {
            // ANR_FIX_9: Use original flags - NO finish() call
            // CallsListActivity stays in background and responds to FocusEvent
            flags = android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("is_active", true)
            putExtra("caller_name", callInfo.displayName)
            putExtra("caller_number", callInfo.number)
            putExtra("avatar_url", callInfo.avatarUrl)
        }
        startActivity(callIntent)
    }

    /**
     * ANR_FIX: Use getInstanceOrNull() to avoid blocking main thread
     */
    private fun startConference() {
        Log.i(TAG, " Starting conference...")
        Log.d(TAG, "[ANR_DEBUG] startConference START")

        try {
            // ANR_FIX: Use getInstanceOrNull() to avoid blocking main thread
            Log.d(TAG, "[ANR_DEBUG] getting LinphoneManager...")
            val linphoneManager = LinphoneManager.getInstanceOrNull()
            Log.d(TAG, "[ANR_DEBUG] LinphoneManager obtained: ${linphoneManager != null}")
            if (linphoneManager == null) {
                Log.e(TAG, " LinphoneManager not initialized")
                android.widget.Toast.makeText(this, LocalizedStrings.get(this, LocalizedStrings.LINPHONE_NOT_INITIALIZED), android.widget.Toast.LENGTH_SHORT).show()
                return
            }
            // FIRE_AND_FORGET: startConference now returns Unit
            Log.d(TAG, "[ANR_DEBUG] calling linphoneManager.startConference()...")
            linphoneManager.startConference()
            Log.d(TAG, "[ANR_DEBUG] startConference() returned")
            Log.i(TAG, " Conference starting...")
            Log.d(TAG, "[ANR_DEBUG] showing Toast...")
            android.widget.Toast.makeText(this, LocalizedStrings.get(this, LocalizedStrings.CONFERENCE_STARTED), android.widget.Toast.LENGTH_SHORT).show()
            Log.d(TAG, "[ANR_DEBUG] Toast shown")

            // CONFERENCE_NAV_FIX: Navigate to CallActivity after starting conference
            // This ensures user sees the conference state immediately
            // Use postDelayed to allow conference to initialize before navigating
            // ANR_FIX_4: Set flag immediately, not in postDelayed
            isNavigating = true
            Log.d(TAG, "[ANR_DEBUG] posting navigation delayed task (500ms)...")
            handler.postDelayed({
                Log.d(TAG, "[ANR_DEBUG] postDelayed EXECUTING - navigating to CallActivity")
                Log.i(TAG, " Navigating to CallActivity after conference start")
                val callIntent = android.content.Intent(this, CallActivity::class.java).apply {
                    // ANR_FIX_9: Use original flags - NO finish() call
                    flags = android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
                    putExtra("is_active", true)
                    putExtra("is_conference", true)
                }
                Log.d(TAG, "[ANR_DEBUG] calling startActivity...")
                startActivity(callIntent)
                Log.d(TAG, "[ANR_DEBUG] startActivity returned")
            }, 500)
            Log.d(TAG, "[ANR_DEBUG] startConference END")
        } catch (e: Exception) {
            Log.e(TAG, " Error starting conference: ${e.message}", e)
            android.widget.Toast.makeText(this, "${LocalizedStrings.get(this, LocalizedStrings.ERROR_PREFIX)}: ${e.message}", android.widget.Toast.LENGTH_SHORT).show()
        }
    }

    // ========================================================================
    // Adapter
    // ========================================================================

    inner class CallsListAdapter(
        private val items: List<LinphoneManager.CallInfo>,
        private val onItemClick: (LinphoneManager.CallInfo) -> Unit,
        private val onTransferClick: (LinphoneManager.CallInfo) -> Unit
    ) : RecyclerView.Adapter<CallsListAdapter.ViewHolder>() {

        inner class ViewHolder(view: View) : RecyclerView.ViewHolder(view) {
            val avatarBackground: View = view.findViewById(R.id.avatar_background)
            val avatarInitials: TextView = view.findViewById(R.id.avatar_initials)
            val callerName: TextView = view.findViewById(R.id.caller_name)
            val callStatus: TextView = view.findViewById(R.id.call_status)
            val callIcon: ImageView = view.findViewById(R.id.call_icon)
            val transferButton: ImageView = view.findViewById(R.id.transfer_button)

            init {
                view.setOnClickListener {
                    val position = adapterPosition
                    if (position != RecyclerView.NO_POSITION) {
                        onItemClick(items[position])
                    }
                }
                transferButton.setOnClickListener {
                    val position = adapterPosition
                    if (position != RecyclerView.NO_POSITION) {
                        onTransferClick(items[position])
                    }
                }
            }
        }

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): ViewHolder {
            val view = LayoutInflater.from(parent.context)
                .inflate(R.layout.calls_list_item, parent, false)
            return ViewHolder(view)
        }

        override fun onBindViewHolder(holder: ViewHolder, position: Int) {
            val callInfo = items[position]

            // Avatar initials
            val initials = getInitials(callInfo.displayName)
            holder.avatarInitials.text = initials

            // Caller name
            holder.callerName.text = callInfo.displayName

            // Call status
            holder.callStatus.text = callInfo.state

            // TRANSFER_BUTTON: Show transfer button on ALL paused calls (not in conference)
            // When clicked, transfers the active call to this paused call
            // Removed 2-call restriction, show on all paused calls
            val showTransferButton = !callInfo.isActive && !callInfo.isInConference
            holder.transferButton.visibility = if (showTransferButton) View.VISIBLE else View.GONE

            // CONFERENCE: Status color - blue for conference, green for active, gray for paused
            when {
                callInfo.isInConference -> {
                    // Conference calls - blue color
                    holder.callStatus.setTextColor(Color.parseColor("#2196F3"))
                    holder.callIcon.setImageResource(R.drawable.arrows_merge)
                    holder.callIcon.setColorFilter(Color.parseColor("#2196F3"))
                }
                callInfo.isActive -> {
                    // Active calls - green color
                    holder.callStatus.setTextColor(Color.parseColor("#193760"))
                    holder.callIcon.setImageResource(R.drawable.phone)
                    holder.callIcon.setColorFilter(Color.parseColor("#193760"))
                }
                else -> {
                    // Paused calls - gray color
                    holder.callStatus.setTextColor(Color.parseColor("#757575"))
                    holder.callIcon.setImageResource(R.drawable.phone_pause)
                    holder.callIcon.setColorFilter(Color.parseColor("#757575"))
                }
            }

            // Apply theme to text
            try {
                val helper = themeHelper ?: return
                val colors = helper.getColors()
                holder.callerName.setTextColor(colors.textPrimary)

                // Avatar colors - special for conference
                val avatarBg = holder.avatarBackground.background as? GradientDrawable
                if (callInfo.isInConference) {
                    // Blue tint for conference
                    avatarBg?.setColor(
                        if (isDarkTheme) Color.parseColor("#1A237E")
                        else Color.parseColor("#E3F2FD")
                    )
                    holder.avatarInitials.setTextColor(
                        if (isDarkTheme) Color.parseColor("#64B5F6")
                        else Color.parseColor("#1976D2")
                    )
                } else {
                    // Default teal
                    avatarBg?.setColor(
                        if (isDarkTheme) Color.parseColor("#1E3A38")
                        else Color.parseColor("#E0F2F1")
                    )
                    holder.avatarInitials.setTextColor(
                        if (isDarkTheme) Color.parseColor("#4DB6AC")
                        else Color.parseColor("#193760")
                    )
                }
            } catch (e: Exception) {
                // Ignore theme errors
            }
        }

        override fun getItemCount() = items.size

        private fun getInitials(name: String): String {
            val parts = name.trim().split(" ")
            return when {
                parts.size >= 2 -> "${parts[0].firstOrNull()?.uppercaseChar() ?: ""}${parts[1].firstOrNull()?.uppercaseChar() ?: ""}"
                parts.isNotEmpty() -> parts[0].take(2).uppercase()
                else -> "?"
            }
        }
    }
}
